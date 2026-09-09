# Skills: put people on a skill from the skill itself

Two endpoints, added to the TypeScript source at
`/root/mcm-wt/campaign-api-preview-blockers` (branch `fix/preview-blockers`,
the branch the skills catalogue itself was built on). **Not deployed.**

    POST /api/campaign/skills/people/get   { skill_id }
      -> { skill_id, name, description, people: [{ user_uuid, stars }] }

    POST /api/campaign/skills/people/set   { skill_id, people: [{ user_uuid, stars }] }
      -> { skill_id, people }

Files touched: `src/interfaces/ISkill.ts`, `src/repositories/SkillRepository.ts`,
`src/controllers/SkillController.ts`, `src/schemas/Skill.ts`, `src/routes/api.ts`.

## Why not just call `skills/user/set` in a loop

`skills/user/set` replaces a person's **whole** skill list. Driving it from the
skill's side would mean reading each person's other ratings and writing them
back — so an admin staffing "Spanish" in one tab could wipe a rating somebody
set on a profile in another. `skills/people/set` writes only the one skill on
each person's row: a `$pull` of that skill_id followed by a `$push`, plus a
`$pull` for everyone dropped from the roster.

`people` is the complete roster: anybody holding the skill who is not in the
list is taken off it. An empty array clears the skill, which is a real thing an
admin may want.

Both writes end in `propagateToQueues()`, the same refresh the profile tab
does, so the `skills` / `skill_stars` / `skill_names` copies on queue members
and agent rows follow the change and the picker rates on the new stars.

## Shipping

The website half (Phone System → Skills → People) calls these two routes and
nothing else new. Deploy them together: without the API the modal shows
"Could not load the people on this skill" rather than an empty roster.
