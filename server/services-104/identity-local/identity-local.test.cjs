/* MCM_IDENTITY_LOCAL_V1 checks - no database, no network, files in a temp folder.
 *   node identity-local.test.cjs [path/to/IdentityLocalController.js]
 */
process.env.MCM_IDENTITY_LOCAL_TEST = "1";
const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Writable } = require("stream");

const source = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, "IdentityLocalController.js");
/* Loaded as CommonJS whatever the surrounding package says (default-api is CommonJS). */
const target = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "idl-src-")), "IdentityLocalController.cjs");
fs.copyFileSync(source, target);
const { createIdentityLocalController } = require(target);

/* A tiny in-memory table with the few Sequelize calls the controller makes. */
function table(name) {
  const rows = [];
  const wrap = (data) => {
    const row = { ...data };
    row.update = async (patch) => { Object.assign(row, patch); return row; };
    row.destroy = async () => { rows.splice(rows.indexOf(row), 1); };
    return row;
  };
  const matches = (row, where = {}) => Object.entries(where).every(([k, v]) => row[k] === v);
  return {
    name, rows,
    create: async (data) => { const row = wrap({ uuid: `${name}-${rows.length + 1}`, ...data }); rows.push(row); return row; },
    findAll: async ({ where }) => rows.filter((row) => matches(row, where)),
    count: async ({ where }) => rows.filter((row) => matches(row, where)).length,
    destroy: async ({ where }) => { for (const row of rows.filter((r) => matches(r, where))) rows.splice(rows.indexOf(row), 1); },
    seed: (data) => { const row = wrap(data); rows.push(row); return row; },
  };
}

/* The company check the real ownRow makes: the row's user is in the caller's company. */
const COMPANY_OF = { "u-ada": "co-1", "u-sam": "co-1", "u-eve": "co-2" };
const ownRow = async (req, Model, where) => {
  const row = Model.rows.find((r) => Object.entries(where).every(([k, v]) => r[k] === v));
  return row && COMPANY_OF[row.user_uuid] === COMPANY_OF[req.auth.uuid] ? row : null;
};

function setup({ admins = ["u-ada"] } = {}) {
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), "idl-"));
  const deps = {
    Identity: table("identity"), IdentityProof: table("proof"), IdentityAddress: table("address"), DIDNumber: table("did"),
    ownRow, storageDir, isAdmin: async (req) => admins.includes(req.auth.uuid), log: () => {},
  };
  return { deps, storageDir, c: createIdentityLocalController(deps) };
}

function response() {
  const out = { status: 200, body: null, headers: {} };
  const res = new Writable({ write(chunk, _e, cb) { out.chunks = (out.chunks || "") + chunk; cb(); } });
  res.status = (s) => { out.status = s; return res; };
  res.json = (b) => { out.body = b; return res; };
  res.setHeader = (k, v) => { out.headers[k] = v; };
  res.on("finish", () => { out.done = true; });
  return { res, out };
}
const tempUpload = (dir, name) => { const p = path.join(dir, `tmp-${Math.random()}`); fs.writeFileSync(p, `file ${name}`); return { path: p, originalname: name, filename: path.basename(p) + path.extname(name) }; };

test("document types come from 695, for each kind of identity", async () => {
  const { c } = setup();
  let r = response(); await c.proofTypes({ body: { type: "Personal" } }, r.res);
  assert.ok(r.out.body.data.result.rows.some((row) => row.id === "passport"));
  r = response(); await c.proofTypes({ body: { type: "Business" } }, r.res);
  assert.ok(r.out.body.data.result.rows.some((row) => row.id === "business_registration"));
  r = response(); await c.supportingDocumentTemplates({}, r.res);
  assert.ok(r.out.body.data.result.rows.length >= 5);
  assert.equal(r.out.body.data.result.rows[0].attributes.name, r.out.body.data.result.rows[0].name, "the form reads attributes.name");
  assert.equal(r.out.body.data.result.rows[0].attributes.url, undefined, "no template file to offer");
});

test("an identity is saved on 695, waiting for review, with an id of its own", async () => {
  const { c, deps } = setup();
  const r = response();
  await c.create({ auth: { uuid: "u-ada" }, body: { type: "Personal", firstname: "Ada" } }, r.res);
  assert.equal(r.out.status, 200);
  const row = r.out.body.data.result.rows;
  assert.match(row.identity_id, /^[0-9a-f-]{36}$/);
  assert.equal(row.status_identity, "pending");
  assert.equal(deps.Identity.rows.length, 1);
});

test("proofs and supporting documents are kept, privately named, and the identity goes back to review", async () => {
  const { c, deps, storageDir } = setup();
  const id = deps.Identity.seed({ identity_id: "id-1", user_uuid: "u-ada", status_identity: "approved" });
  const files = [tempUpload(storageDir, "passport.pdf"), tempUpload(storageDir, "licence.png")];
  let r = response();
  await c.uploadProofs({ auth: { uuid: "u-ada" }, files, body: { identity_id: "id-1", proof_type_id: ["passport", "driving_licence"] } }, r.res);
  assert.equal(r.out.status, 200, JSON.stringify(r.out.body));
  assert.equal(deps.IdentityProof.rows.length, 2);
  for (const proof of deps.IdentityProof.rows) {
    assert.match(proof.filename, /^[0-9a-f-]{36}\.(pdf|png)$/);
    assert.ok(fs.existsSync(path.join(storageDir, proof.filename)));
    assert.equal(proof.proof_of, "identity");
  }
  assert.equal(id.status_identity, "pending");
  r = response();
  await c.uploadSupportingDocuments({ auth: { uuid: "u-ada" }, files: [tempUpload(storageDir, "bill.pdf")], body: { identity_id: "id-1", "supporting_document_template_id[]": "utility_bill" } }, r.res);
  assert.equal(r.out.status, 200, JSON.stringify(r.out.body));
  assert.equal(deps.IdentityProof.rows.filter((p) => p.proof_of === "supporting_document").length, 1);
});

test("an upload is refused when a type is missing or unknown, and nothing is kept", async () => {
  const { c, deps, storageDir } = setup();
  deps.Identity.seed({ identity_id: "id-1", user_uuid: "u-ada" });
  for (const types of [[], ["passport", "visa"], ["not-a-type"]]) {
    const file = tempUpload(storageDir, "a.pdf");
    const r = response();
    await c.uploadProofs({ auth: { uuid: "u-ada" }, files: [file], body: { identity_id: "id-1", proof_type_id: types } }, r.res);
    assert.equal(r.out.status, 422, JSON.stringify(types));
    assert.equal(fs.existsSync(file.path), false, "the temporary upload is removed");
  }
  assert.equal(deps.IdentityProof.rows.length, 0);
});

test("another company's identity can be neither given documents, reviewed nor deleted", async () => {
  const { c, deps, storageDir } = setup({ admins: ["u-eve"] });
  deps.Identity.seed({ identity_id: "id-1", user_uuid: "u-ada", status_identity: "pending" });
  let r = response();
  await c.uploadProofs({ auth: { uuid: "u-eve" }, files: [tempUpload(storageDir, "x.pdf")], body: { identity_id: "id-1", proof_type_id: ["passport"] } }, r.res);
  assert.equal(r.out.status, 422);
  r = response(); await c.review({ auth: { uuid: "u-eve" }, body: { identity_id: "id-1", status: "approved" } }, r.res);
  assert.equal(r.out.status, 422);
  r = response(); await c.remove({ auth: { uuid: "u-eve" }, params: { identity_id: "id-1" } }, r.res);
  assert.equal(r.out.status, 422);
  assert.equal(deps.Identity.rows.length, 1);
});

test("review: verified, or rejected with a reason the person can act on", async () => {
  const { c, deps } = setup();
  const id = deps.Identity.seed({ identity_id: "id-1", user_uuid: "u-sam", status_identity: "pending", identity: { firstname: "Sam" } });
  let r = response(); await c.review({ auth: { uuid: "u-ada" }, body: { identity_id: "id-1", status: "rejected" } }, r.res);
  assert.equal(r.out.status, 422, "a rejection needs a reason");
  r = response(); await c.review({ auth: { uuid: "u-ada" }, body: { identity_id: "id-1", status: "rejected", note: "Passport has expired" } }, r.res);
  assert.equal(r.out.status, 200);
  assert.equal(id.status_identity, "rejected");
  assert.equal(id.identity._review.note, "Passport has expired");
  assert.equal(id.identity.firstname, "Sam", "the details are kept");
  r = response(); await c.review({ auth: { uuid: "u-ada" }, body: { identity_id: "id-1", status: "approved" } }, r.res);
  assert.equal(id.status_identity, "approved");
  r = response(); await c.review({ auth: { uuid: "u-ada" }, body: { identity_id: "id-1", status: "maybe" } }, r.res);
  assert.equal(r.out.status, 422);
});

test("changing a verified identity sends it back to review", async () => {
  const { c, deps } = setup();
  const id = deps.Identity.seed({ identity_id: "id-1", user_uuid: "u-ada", status_identity: "approved" });
  const r = response(); await c.update({ auth: { uuid: "u-ada" }, body: { uuid: "id-1", firstname: "Ada" } }, r.res);
  assert.equal(r.out.status, 200);
  assert.equal(id.status_identity, "pending");
});

test("a document opens for its uploader or an admin of the company, and nobody else", async () => {
  const { c, deps, storageDir } = setup({ admins: ["u-ada"] });
  fs.writeFileSync(path.join(storageDir, "f1.pdf"), "%PDF");
  deps.IdentityProof.seed({ uuid: "p1", user_uuid: "u-sam", filename: "f1.pdf", proof_name: "passport.pdf" });
  const open = async (uuid) => { const r = response(); await c.openDocument({ auth: { uuid }, params: { uuid: "p1" } }, r.res); await new Promise((d) => setTimeout(d, 20)); return r.out; };
  let out = await open("u-sam");
  assert.equal(out.headers["Content-Type"], "application/pdf");
  assert.equal(out.headers["Cache-Control"], "private, no-store");
  assert.equal(out.chunks, "%PDF");
  out = await open("u-ada");
  assert.equal(out.chunks, "%PDF");
  deps.IdentityProof.rows[0].user_uuid = "u-ada";
  out = await open("u-sam");
  assert.equal(out.status, 403, "a colleague who is not an admin");
  out = await open("u-eve");
  assert.equal(out.status, 404, "another company");
});

test("a stored name cannot reach outside the storage folder", async () => {
  const { c, deps } = setup();
  deps.IdentityProof.seed({ uuid: "p1", user_uuid: "u-ada", filename: "../../.env", proof_name: "x" });
  const r = response(); await c.openDocument({ auth: { uuid: "u-ada" }, params: { uuid: "p1" } }, r.res);
  assert.equal(r.out.status, 404);
});

test("deleting an identity removes its documents and files; a linked one is refused", async () => {
  const { c, deps, storageDir } = setup();
  deps.Identity.seed({ identity_id: "id-1", user_uuid: "u-ada" });
  fs.writeFileSync(path.join(storageDir, "f1.pdf"), "x");
  deps.IdentityProof.seed({ uuid: "p1", identity_id: "id-1", user_uuid: "u-ada", filename: "f1.pdf" });
  deps.DIDNumber.seed({ identity_id: "id-1" });
  let r = response(); await c.remove({ auth: { uuid: "u-ada" }, params: { identity_id: "id-1" } }, r.res);
  assert.equal(r.out.status, 422);
  deps.DIDNumber.rows.length = 0;
  r = response(); await c.remove({ auth: { uuid: "u-ada" }, params: { identity_id: "id-1" } }, r.res);
  assert.equal(r.out.status, 200);
  assert.equal(deps.Identity.rows.length + deps.IdentityProof.rows.length, 0);
  await new Promise((d) => setTimeout(d, 20));
  assert.equal(fs.existsSync(path.join(storageDir, "f1.pdf")), false);
});
