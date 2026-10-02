#!/usr/bin/env python3
"""The real patcher, made to die. For test/patch-tree.test.sh only.

    DIE_AT=<n> DIE_HOW=between|midway|garbage  dying_patcher.py <dist>

It is patch_dist.py itself - the same edits, the same order - with its two
writing steps counted: keeping an original (`keep`) and writing a file (`put`).

    between   at the n-th step the process is killed (SIGKILL: no clean-up, as
              a real death) before that step does anything
    midway    the same, but half a file is first left under the step's
              unfinished name - what a process killed while writing leaves
    garbage   nothing dies: every step is taken, and then the n-th file written
              is broken, so that it no longer parses. The patcher still says
              it succeeded.
"""
import os
import signal
import sys

sys.dont_write_bytecode = True  # no __pycache__ beside the patcher
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import patch_dist  # noqa: E402

DIE_AT = int(os.environ["DIE_AT"])
DIE_HOW = os.environ.get("DIE_HOW", "between")
steps = 0
written = []


def counted(real, kind):
    def step(path, *rest):
        global steps
        steps += 1
        if DIE_HOW != "garbage" and steps == DIE_AT:
            if DIE_HOW == "midway":
                unfinished = "%s.%s" % (path, patch_dist.PARTIAL) if kind == "put" else "%s.%s-%s.%s" % (path, patch_dist.BACKUP, rest[0], patch_dist.PARTIAL)
                with open(unfinished, "w") as handle:
                    handle.write("half a fi")
            os.kill(os.getpid(), signal.SIGKILL)
        if kind == "put":
            written.append(path)
        return real(path, *rest)
    return step


patch_dist.keep = counted(patch_dist.keep, "keep")
patch_dist.put = counted(patch_dist.put, "put")
sys.argv = [patch_dist.__file__] + sys.argv[1:]
code = patch_dist.main()
if DIE_HOW == "garbage" and code == 0 and written:
    with open(written[min(DIE_AT, len(written)) - 1], "a") as handle:
        handle.write("\n}{ this is not JavaScript\n")
if os.environ.get("COUNT_STEPS"):
    sys.stderr.write("steps %d\n" % steps)
sys.exit(code)
