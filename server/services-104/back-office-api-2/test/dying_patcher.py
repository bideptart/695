#!/usr/bin/env python3
"""The real patcher of the second back-office patch, made to die. For test/patch-tree.test.sh only.

    DIE_AT=<n> DIE_HOW=between|midway|garbage  dying_patcher.py <dist>

It is patch_dist.py itself - the same edits, the same order - with its two
writing steps counted: keeping an original (`keep`) and writing a file (`put`,
which is also how the note of what is about to be written is made).

    between   at the n-th step the process is killed (SIGKILL: no clean-up, as
              a real death) before that step does anything
    midway    the same, but half a file is first left under the step's
              unfinished name - what a process killed while writing leaves
    garbage   nothing dies: the n-th file the patcher edits comes out of its
              edit broken, so that it no longer parses - a mistake in the
              patch itself. The patcher notes it, writes it and says it
              succeeded, as it would.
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
        return real(path, *rest)
    return step


patch_dist.keep = counted(patch_dist.keep, "keep")
patch_dist.put = counted(patch_dist.put, "put")
if DIE_HOW == "garbage":
    which = (DIE_AT - 1) % len(patch_dist.FILES)
    rel, real_edit = patch_dist.FILES[which]
    patch_dist.FILES[which] = (rel, lambda src: real_edit(src) + "\n}{ this is not JavaScript\n")
sys.argv = [patch_dist.__file__] + sys.argv[1:]
code = patch_dist.main()
if os.environ.get("COUNT_STEPS"):
    sys.stderr.write("steps %d\n" % steps)
sys.exit(code)
