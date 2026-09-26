import WebSocket from "ws";

const widgetKey = process.argv[2];
const userMessage = process.argv.slice(3).join(" ") || "hi";
if (!widgetKey) {
  console.error("widget key required");
  process.exit(1);
}

const sessionResp = await fetch("http://127.0.0.1:8095/api/embed/session", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ widgetKey, parentOrigin: "https://qa.mycountrymobile.com" }),
});
const session = await sessionResp.json();
console.log("embed", sessionResp.status, JSON.stringify(session));

if (!session.token) process.exit(0);

const ws = new WebSocket(
  "ws://127.0.0.1:8095/chat/ws?token=" + encodeURIComponent(session.token),
);
const messages = [];
let sent = false;
let done = false;
const finish = () => {
  if (done) return;
  done = true;
  console.log(messages.join("\n"));
  ws.close();
};

ws.on("message", (data) => {
  const text = String(data);
  messages.push(text);
  if (!sent && (text.includes('"type":"ready"') || text.includes('"type":"assistant_message"'))) {
    sent = true;
    ws.send(JSON.stringify({ type: "message", text: userMessage }));
  }
  if (text.includes('"type":"assistant_done"') || text.includes('"type":"error"')) finish();
});

ws.on("error", (err) => {
  console.error("ws error", err.message);
  process.exit(1);
});

setTimeout(finish, 20000);
