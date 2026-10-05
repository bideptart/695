#!/usr/bin/env node
"use strict";
/* Passes request log files that are already on disk through the redaction the
 * live logger now applies - helpers/requestLogRedaction's redactLogText, the
 * same file, given on the command line - so that what was written before the
 * logger had it holds no secret either. Run by install-log-rotation.sh
 * --scrub-old; that script chooses the files, and for each of them which of
 * the two ways below it is written.
 *
 *   node scrub-request-logs.cjs <helper.js> report|write|report-inplace|inplace <longest line, MB> <file>...
 *
 * It answers one line per file, tab-separated, and NOTHING ELSE:
 *
 *   <state> <lines read> <lines changed> <masks applied> <file> [<why, or for a file scrubbed in place: "withheld=<n>">]
 *
 * state: clean (nothing to mask), would-scrub (report, report-inplace),
 * scrubbed (write, inplace), failed. Counts only. A value that was masked, or
 * any other part of a line, is never printed - not in an error either: an
 * error is reported by its code.
 *
 * TWO WAYS OF WRITING, for two kinds of file.
 *
 *   write     a file nothing has open and nothing appends to any more: written
 *             anew beside the original and renamed over it (below)
 *   inplace   a file a service is APPENDING TO, or holds open - today's log,
 *             api.log, a log pm2 holds: every line that needs masking is
 *             overwritten WHERE IT STANDS, with exactly as many bytes as it
 *             had. The file is never renamed, never truncated, never made a
 *             byte longer or shorter, and nothing is written at or after the
 *             size it had when the scrub opened it. A service appends at the
 *             END of its file (it opened it for appending), so what it writes
 *             meanwhile lands after everything this touches: not a line can
 *             be lost, moved or torn. A new file under the same name, as
 *             `write` makes, would be a file the service is NOT writing to:
 *             its next lines would go to the old one and be gone.
 *             To keep the length, a masked line is padded with spaces before
 *             its line end; if the mask makes the line LONGER than it was (a
 *             one-digit value becomes five stars) the masks in that line are
 *             written as one star each; if that is still too long (the value
 *             was empty: there was nothing to hide) they are left out; if it
 *             is still too long (a bare digit under a secret name: "otp":1)
 *             a mask that stands as a whole quoted value is written as 0; and
 *             if it is STILL too long the whole line is written as stars -
 *             withheld, and counted. None of these forms can hold what was
 *             masked: each is the redacted line with its stars taken away or
 *             changed. A last line with no line end yet is left for the next
 *             run: its writer may be in the middle of it. A .gz file is never
 *             scrubbed this way.
 *
 *             WHAT CAN GO WRONG WITH IT, AND WHAT THEN.
 *             The file SHRINKS under the scrub (something truncated it - a
 *             copy-then-truncate rotation, a hand): a write at an offset
 *             beyond the new end would fill the gap with zero bytes. The size
 *             is looked at before every write, and before every block that is
 *             read: once it is below what it was when the scrub began, that
 *             file is stopped, said to have failed, and the run ends non-zero.
 *             (Between the look and the write there is no lock; a file
 *             truncated in those microseconds can still get one line written
 *             past its end.)
 *             The scrub is STOPPED (Ctrl-C, a kill): it stops between two
 *             lines, says how far it got, and ends non-zero. A line is written
 *             with ONE write of the bytes that differ, so it is either as it
 *             was or as it should be. A kill that cannot be caught (-9) can
 *             land inside that one write: one line may then be part new, part
 *             old - the same length, nothing of another line touched. In
 *             every case a second run finishes the work: a line already done
 *             is left as it is.
 *             The file's TIME: a file nothing appended to meanwhile is given
 *             back the modification time it had, so the daily job's 7- and
 *             90-day clocks are not started again by the scrub.
 *
 * How a file is read: as a stream, one line at a time - a line being what the
 * logger wrote in one go - so memory is bounded by the longest line, not by the
 * file (a 1 GB file is fine; a line longer than the limit given fails the file
 * and leaves it as it is). A .gz file is unpacked and packed again on the way.
 *
 * WHICH REDACTION. The live logger does not search an entry longer than its
 * ceiling (256 kB) at all - it writes its length instead - because a request
 * waits while it searches. Nobody waits for this: where the helper has
 * redactStoredLogText (the same rules, no ceiling) that is what a line is put
 * through, so a long line of an old log is searched and KEPT, not replaced by
 * its length. A helper from before that function is used as it always was.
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
if (!helperPath || !["report", "write", "report-inplace", "inplace"].includes(mode) || !/^\d+$/.test(maxLineMb || "") || files.length === 0) {
    process.stderr.write("usage: scrub-request-logs.cjs <helper.js> report|write|report-inplace|inplace <longest line, MB> <file>...\n");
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
const redactLine = typeof helper.redactStoredLogText === "function" ? helper.redactStoredLogText : helper.redactLogText;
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
/* Asked to stop: the file in hand is stopped between two lines, and said so. */
let stopping = false;
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => { stopping = true; });
const breathe = () => new Promise((resolve) => setImmediate(resolve));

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
        if (stopping) throw new Refused("stopped before it was finished: it is as it was");
        lines += 1;
        const text = bytes.toString("utf8");
        const redacted = redactLine(text);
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

/* A masked line as it is written in place: exactly `want` bytes. */
const QUOTED_STAR_RUN = /"\*{5,}"/g;
function fitted(want, redacted) {
    let bytes = Buffer.from(redacted, "utf8");
    let withheld = false;
    if (bytes.length > want) bytes = Buffer.from(redacted.replace(STAR_RUN, "*"), "utf8");
    if (bytes.length > want) bytes = Buffer.from(redacted.replace(STAR_RUN, ""), "utf8");
    if (bytes.length > want) bytes = Buffer.from(redacted.replace(QUOTED_STAR_RUN, "0").replace(STAR_RUN, ""), "utf8");
    if (bytes.length > want) { bytes = Buffer.alloc(want, 0x2a); withheld = true; }
    if (bytes.length < want) bytes = Buffer.concat([bytes, Buffer.alloc(want - bytes.length, 0x20)], want);
    return { bytes, withheld };
}

/* A file that is being appended to, or held open: scrubbed where it stands. */
async function scrubInPlace(file, WRITE) {
    if (file.endsWith(".gz")) throw new Refused("a .gz file is not scrubbed in place");
    const fd = fs.openSync(file, WRITE ? "r+" : "r");
    try {
        const stat = fs.fstatSync(fd);
        if (!stat.isFile()) throw new Refused("not a regular file");
        /* Nothing at or after this is read or written: it is the service's to append to. */
        const size = stat.size;
        let lines = 0, changed = 0, masks = 0, withheld = 0;
        const sofar = () => (WRITE && changed ? `; ${changed} of its lines had been scrubbed, and a second run does the rest` : "");
        /* The file must be at least as long as it was: a write beyond a new end would fill the gap with zero bytes. */
        const stillWhole = () => {
            const now = fs.fstatSync(fd).size;
            if (now < size) throw new Refused(`it SHRANK while it was being scrubbed (${size} bytes when the scrub began, ${now} now): stopped${sofar()}`);
        };
        const line = (bytes, offset) => {
            lines += 1;
            const body = bytes.subarray(0, bytes.length - 1);
            if (body.length === 0) return;
            const text = body.toString("utf8");
            const redacted = redactLine(text);
            if (redacted === text) return;
            if (typeof redacted !== "string" || redacted === helper.WITHHELD) throw new Refused("a line could not be checked");
            const made = fitted(body.length, redacted);
            /* a line an earlier run already wrote in its shorter form is as it would be written again */
            if (made.bytes.equals(body)) return;
            changed += 1;
            masks += Math.max(1, starRuns(redacted) - starRuns(text));
            if (made.withheld) withheld += 1;
            if (WRITE) {
                /* ONE write, of the bytes from the first that differs to the last: the line is as it was or as it should be. */
                let first = 0, last = body.length;
                while (first < last && made.bytes[first] === body[first]) first += 1;
                while (last > first && made.bytes[last - 1] === body[last - 1]) last -= 1;
                stillWhole();
                let done = first;
                while (done < last) done += fs.writeSync(fd, made.bytes, done, last - done, offset + done);
            }
        };
        const chunk = Buffer.allocUnsafe(1 << 20);
        let position = 0, parts = [], partsBytes = 0, lineStart = 0;
        while (position < size) {
            /* between two blocks: anything that is waiting - a signal to stop - is heard */
            await breathe();
            stillWhole();
            const got = fs.readSync(fd, chunk, 0, Math.min(chunk.length, size - position), position);
            if (got <= 0) break;
            const read = chunk.subarray(0, got);
            let from = 0, at;
            while ((at = read.indexOf(10, from)) !== -1) {
                if (stopping) throw new Refused(`stopped before it was finished${sofar()}`);
                const piece = read.subarray(from, at + 1);
                const whole = parts.length ? Buffer.concat([...parts, piece], partsBytes + piece.length) : Buffer.from(piece);
                parts = []; partsBytes = 0;
                line(whole, lineStart);
                lineStart += whole.length;
                from = at + 1;
            }
            if (from < got) {
                parts.push(Buffer.from(read.subarray(from))); partsBytes += got - from;
                if (partsBytes > MAX_LINE) throw new Refused(`a line longer than ${maxLineMb} MB`);
            }
            position += got;
        }
        if (WRITE && changed) {
            fs.fsyncSync(fd);
            /* Nothing was appended meanwhile: the file keeps the time it had, and the daily job's clocks with it. */
            if (fs.fstatSync(fd).size === size) {
                fs.futimesSync(fd, stat.atimeMs / 1000, stat.mtimeMs / 1000);
                /* ...unless a line arrived in that very moment: then its time is now. */
                if (fs.fstatSync(fd).size !== size) { const now = Date.now() / 1000; fs.futimesSync(fd, now, now); }
            }
        }
        return { state: changed ? (WRITE ? "scrubbed" : "would-scrub") : "clean", lines, changed, masks, withheld };
    }
    finally {
        fs.closeSync(fd);
    }
}

(async () => {
    let failed = 0;
    for (const file of files) {
        let answer;
        try {
            let result;
            if (stopping) throw new Refused("not begun: the scrub was stopped");
            if (mode === "inplace" || mode === "report-inplace") {
                result = await scrubInPlace(file, mode === "inplace");
            }
            else {
                /* A file is read through first. Only one that needs masking is then
                   written anew: a file with nothing to mask, and its directory, are
                   not touched in any way - no temporary file is ever made beside it. */
                result = await scrub(file, false);
                if (mode === "write" && result.changed) result = await scrub(file, true);
            }
            answer = [result.state, result.lines, result.changed, result.masks, file];
            if (result.withheld !== undefined) answer.push(`withheld=${result.withheld}`);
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
