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
        console.error("Error fetching log list:", err);
    }
}

async function fetchLogContent(fileName) {
    try {
        const res = await fetch(`/api/logs/${fileName}`);
        const text = await res.text();

        const logContainer = document.querySelector('#logContent');
        if (!logContainer) return;
        
        logContainer.innerHTML = `<pre>${text}</pre>`;
    } catch (err) {
        console.error(`Error fetching log file ${fileName}:`, err);
    }
}

fetchLatestLogFile();
