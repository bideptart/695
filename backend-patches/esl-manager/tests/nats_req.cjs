const { connect, StringCodec } = require("/opt/esl-manager/node_modules/nats");
(async () => {
  const [subj, json] = process.argv.slice(2);
  const nc = await connect({ servers: "127.0.0.1:4222" });
  const sc = StringCodec();
  try {
    const m = await nc.request(subj, sc.encode(json), { timeout: 8000 });
    console.log(sc.decode(m.data));
  } catch (e) { console.log(JSON.stringify({ error: String(e.message || e) })); }
  await nc.drain();
})();
