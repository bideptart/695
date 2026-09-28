async function fetchLogFiles() {
  let response;
  try {
    response = await fetch("/logs/files");
  } catch (error) {
    //         console.log(error);
  }
  const logFiles = await response.json();

  const tableBody = document.querySelector("#logsTable tbody");
  logFiles.forEach((file) => {
    const row = document.createElement("tr");
    row.dataset.filename = file; // Store the filename in the row's data attribute
    row.innerHTML = `<th>${file}</th>`;
    row.addEventListener("click", () => fetchLogContent(file, row)); // Pass row to append content
    tableBody.appendChild(row);
  });
}

// Fetch and toggle the visibility of the content of a log file inside the <th> tag
async function fetchLogContent(filename, row) {
  const th = row.querySelector("th");
  const existingLogContent = th.querySelector(".log-content"); // Check if content already exists

  if (existingLogContent) {
    // If content exists, toggle its visibility
    existingLogContent.style.display =
      existingLogContent.style.display === "none" ? "block" : "none";
  } else {
    // If content doesn't exist, fetch and append it
    const response = await fetch(`/logs/${filename}`);
    const logContent = await response.text();

    // Create a new <div> element to display the log content
    const div = document.createElement("div");
    div.classList.add("log-content");
    div.textContent = logContent;

    // Append the log content
    th.appendChild(div);
  }
}

// Initial fetch when the page loads
fetchLogFiles();
