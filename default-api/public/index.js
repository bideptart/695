async function fetchLatestLogFile() {
    try {
        const response = await fetch('/api/logs/file');
        const files = await response.json();

        if (!files.length) {
            document.querySelector('#logContent').innerHTML = "No log files found.";
            return;
        }

        // Get the last file (assuming 'files' is sorted newest last)
        const latestFile = files[files.length - 1];

        await fetchLogContent(latestFile); // Load only this one
    } catch (err) {
        console.log("🚀 ~ fetchLatestLogFile ~ err:", err)
    }
}

async function fetchLogContent(fileName) {
    try {
        const res = await fetch(`/api/logs/${fileName}`);
        const text = await res.text();

        const entries = text.split(/\[(.*?)\] Response:/g)
            .map((entry, idx, arr) => {
                if (idx % 2 === 0 && entry.trim()) {
                    const timestamp = arr[idx - 1] ? `[${arr[idx - 1]}] Response:` : "";
                    return timestamp + entry.trim();
                }
                return null;
            })
            .filter(Boolean);

        const lastFour = entries.slice(-7).join("\n\n");

        const logContainer = document.querySelector('#logContent');
        if (!logContainer) return;

        logContainer.innerHTML = `<pre>${lastFour}</pre>`;
    } catch (err) {
        console.log(`🚀 ~ fetchLogContent ~ err: ~ filename:- ${fileName}:-`, err)
    }
}


fetchLatestLogFile();
