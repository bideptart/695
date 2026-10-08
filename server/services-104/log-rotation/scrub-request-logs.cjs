#!/usr/bin/env node
"use strict";
/* Passes request log files that are already on disk through the redaction the
 * live logger now applies - helpers/requestLogRedaction's redactLogText, the
 * same file, given on the command line - so that what was written before the
 * logger had it holds no secret either. Run by install-log-rotation.sh
 * --scrub-old; that script chooses the files (never the one a service is
 * appending to today, never one a process has open).
 *
 *   node scrub-request-logs.cjs <helper.js> report|write <longest line, MB> <file>...
 *
 * It answers one line per file, tab-separated, and NOTHING ELSE:
 *
 *   <state> <lines read> <lines changed> <masks applied> <file> [<why>]
 *
 * state: clean (nothing to mask), would-scrub (report), scrubbed (write),
 * failed. Counts only. A value that was masked, or any other part of a line, is
 * never printed - not in an error either: an error is reported by its code.
 *
 * How a file is read: as a stream, one line at a time - a line being what the
 * logger wrote in one go - so memory is bounded by the longest line, not by the
 * file (a 1 GB file is fine; a line longer than the limit given fails the file
 * and leaves it as it is). A .gz file is unpacked and packed again on the way.
 *
 * How a file is written (write only, and only if a first reading found something
 * to mask - so it is read twice): to a new file beside it, mode 0600, with the owner and the times of the original;
 * flushed to disk; then renamed over the original. The original is never
 * truncated or written into. If it changed while it was being read, the new
 * file is thrown away and the original left. A line that was not changed is
 * written back as the very bytes that were read.
 *
 * A mask is counted as a run of five or more "*" that the line did not have
 * before - what the helper puts in place of every kind of value it hides.
 */
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { once } = require("events");
const { finished } = require("stream/promises");

const [helperPath, mode, maxLineMb, ...files] = process.argv.slice(2);
if (!helperPath || !["report", "write"].includes(mode) || !/^\d+$/.test(maxLineMb || "") || files.length === 0) {
    process.stderr.write("usage: scrub-request-logs.cjs <helper.js> report|write <longest line, MB> <file>...\n");
    process.exit(2);
}
let helper;
try {
    helper = require(path.resolve(helperPath));
}
catch (error) {
    process.stderr.write(`the redaction helper could not be loaded (${error.code || "error"})\n`);
    process.exit(2);
}
if (typeof helper.redactLogText !== "function") {
    process.stderr.write("the redaction helper has no redactLogText\n");
    process.exit(2);
}
const MAX_LINE = Number(maxLineMb) * 1024 * 1024;
const STAR_RUN = /\*{5,}/g;
const starRuns = (text) => (text.match(STAR_RUN) || []).length;

class Refused extends Error { }

let temporary = null;
const dropTemporary = () => {
    if (temporary) {
        try { fs.unlinkSync(temporary); } catch (error) { /* already gone */ }
        temporary = null;
    }
};
process.on("exit", dropTemporary);
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => process.exit(1));

async function scrub(file, WRITE) {
    const before = fs.lstatSync(file);
    if (!before.isFile()) throw new Refused("not a regular file");
    const packed = file.endsWith(".gz");
    const source = fs.createReadStream(file, { highWaterMark: 1 << 20 });
    const input = packed ? source.pipe(zlib.createGunzip({ chunkSize: 1 << 20 })) : source;
    if (packed) source.on("error", (error) => input.destroy(error));

    let fd = null, sink = null, output = null, sinkError = null;
    if (WRITE) {
        temporary = `${file}.scrub-tmp-${process.pid}`;
        fd = fs.openSync(temporary, "wx", 0o600);
        sink = fs.createWriteStream(null, { fd, autoClose: false });
        output = packed ? zlib.createGzip() : sink;
        if (packed) output.pipe(sink);
        /* A write that fails (a full disk) must stop the file, not hang it. */
        sink.on("error", (error) => { sinkError = error; if (output !== sink) output.destroy(error); });
        if (output !== sink) output.on("error", (error) => { sinkError = sinkError || error; });
    }
    let waiting = [], waitingBytes = 0;
    const flush = async () => {
        if (sinkError) throw sinkError;
        if (!waitingBytes) return;
        const block = waiting.length === 1 ? waiting[0] : Buffer.concat(waiting, waitingBytes);
        waiting = []; waitingBytes = 0;
        if (!output.write(block)) await once(output, "drain");
    };
    const keep = async (bytes) => {
        if (!output) return;
        waiting.push(bytes); waitingBytes += bytes.length;
        if (waitingBytes >= (1 << 20)) await flush();
    };

    let lines = 0, changed = 0, masks = 0;
    const line = async (bytes) => {
        lines += 1;
        const text = bytes.toString("utf8");
        const redacted = helper.redactLogText(text);
        if (redacted === text) return keep(bytes);
        if (typeof redacted !== "string" || redacted === helper.WITHHELD) throw new Refused("a line could not be checked");
        changed += 1;
        masks += Math.max(1, starRuns(redacted) - starRuns(text));
        return keep(Buffer.from(redacted, "utf8"));
    };

    try {
        let parts = [], partsBytes = 0;
        for await (const chunk of input) {
            let from = 0, at;
            while ((at = chunk.indexOf(10, from)) !== -1) {
                const piece = chunk.subarray(from, at + 1);
                const whole = parts.length ? Buffer.concat([...parts, piece], partsBytes + piece.length) : piece;
                parts = []; partsBytes = 0;
                await line(whole);
                from = at + 1;
            }
            if (from < chunk.length) {
                parts.push(chunk.subarray(from)); partsBytes += chunk.length - from;
                if (partsBytes > MAX_LINE) throw new Refused(`a line longer than ${maxLineMb} MB`);
            }
        }
        if (partsBytes) await line(Buffer.concat(parts, partsBytes));

        if (!WRITE) return { state: changed ? "would-scrub" : "clean", lines, changed, masks };
        await flush();
        output.end();
        await finished(sink);
        if (sinkError) throw sinkError;
        if (!changed) {
            fs.closeSync(fd); fd = null;
            dropTemporary();
            return { state: "clean", lines, changed, masks };
        }
        fs.fchmodSync(fd, 0o600);
        try { fs.fchownSync(fd, before.uid, before.gid); }
        catch (error) { if (fs.fstatSync(fd).uid !== before.uid) throw error; }
        fs.futimesSync(fd, before.atimeMs / 1000, before.mtimeMs / 1000);
        fs.fsyncSync(fd);
        fs.closeSync(fd); fd = null;
        const after = fs.lstatSync(file);
        if (after.ino !== before.ino || after.size !== before.size || after.mtimeMs !== before.mtimeMs) {
            throw new Refused("it changed while it was being read");
        }
        fs.renameSync(temporary, file);
        temporary = null;
        const directory = fs.openSync(path.dirname(file), "r");
        try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
        return { state: "scrubbed", lines, changed, masks };
    }
    finally {
        source.destroy();
        if (output) output.destroy();
        if (sink) sink.destroy();
        if (fd !== null) { try { fs.closeSync(fd); } catch (error) { /* closed */ } }
        dropTemporary();
    }
}

(async () => {
    let failed = 0;
    for (const file of files) {
        let answer;
        try {
            /* A file is read through first. Only one that needs masking is then
               written anew: a file with nothing to mask, and its directory, are
               not touched in any way - no temporary file is ever made beside it. */
            let result = await scrub(file, false);
            if (mode === "write" && result.changed) result = await scrub(file, true);
            answer = [result.state, result.lines, result.changed, result.masks, file];
        }
        catch (error) {
            failed += 1;
            const why = error instanceof Refused ? error.message : `error ${error.code || "while reading"}`;
            answer = ["failed", 0, 0, 0, file, why];
        }
        process.stdout.write(`${answer.join("\t")}\n`);
    }
    process.exit(failed ? 1 : 0);
})();
