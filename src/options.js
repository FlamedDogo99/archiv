import {getAllMetadata, getAllGroups, remove as deleteResource, removeGroup} from "./storage.js"

const table = document.getElementById("resourcesTable");
function formatTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  return d.toLocaleString();
}

function createTable() {
  const table = document.createElement("table");
  const thead = document.createElement("thead");
  table.appendChild(thead);
  const tr = document.createElement("tr");
  thead.appendChild(tr);
  const headers = ["URL", "Status", "Content-Type", "Method", "Time", "Action"];

  headers.forEach(item => {
    const th = document.createElement("th");
    th.textContent = item;
    tr.appendChild(th);
  })
  const tbody = document.createElement("tbody");
  table.appendChild(tbody);
  return table;
}

async function renderTable() {
  const tbody = table.tBodies[0];
  tbody.replaceChildren();
  const groups = [];
  for await (const group of getAllGroups()) {
    groups.push(buildGroup(group));
  }
  tbody.append(...groups);
}

function buildGroup(group) {
  const groupTr = document.createElement("tr");
  const td = document.createElement("td");
  td.textContent = group;
  groupTr.appendChild(td);

  const loadTd = document.createElement("td");
  const loadButton = document.createElement("button");
  loadButton.textContent = "Load Items";
  loadButton.addEventListener("click", async () => {
    const tr = document.createElement("tr");
    groupTr.table = tr;
    const td = document.createElement("td");
    td.colSpan = 10;
    tr.appendChild(td);
    const table = createTable();
    td.appendChild(table);
    const tbody = table.tBodies[0]
    const children = [];
    try {
      for await (const entry of getAllMetadata(group)) {
        children.push(buildTableRow(entry, group, groupTr));
      }
      tbody.append(...children);
      groupTr.parentNode.insertBefore(tr, groupTr.nextSibling);

    } catch (error) {
      console.error("Failed to load resources for group:", group)
    } finally {
      loadButton.remove();
    }
  }, {once: true});
  loadTd.appendChild(loadButton);
  groupTr.appendChild(loadTd);

  const deleteTd = document.createElement("td");
  const deleteButton = document.createElement("button");
  deleteButton.addEventListener("click", async () => {
    try {
      await removeGroup(group);
      if(groupTr.table) groupTr.table.remove();
      groupTr.remove();
    } catch (err) {
      console.error("Failed to delete group:", group, err);
    }
  });
  deleteButton.textContent = "Delete Group";
  deleteTd.appendChild(deleteButton);
  groupTr.appendChild(deleteTd);

  return groupTr;
}

function buildTableRow(res, group, groupTr) {
  const tr = document.createElement("tr");

  const fields = [
    res.url,
    res.status || "",
    res.contentType || "",
    res.method || "",
    formatTime(res.time),
  ];

  fields.forEach((val) => {
    const td = document.createElement("td");
    td.textContent = val;
    tr.appendChild(td);
  });

  const deleteTd = document.createElement("td");
  const deleteButton = document.createElement("button");
  deleteButton.textContent = "Delete";
  deleteButton.addEventListener("click", async () => {
    debugger
    try {
      await deleteResource(res.key, group);
      if(tr.parentNode.rows.length === 1) {
        groupTr.table.remove();
        groupTr.remove();
      }
      tr.remove();
    } catch (err) {
      console.error("Failed to delete resource:", err);
    }
  });
  deleteTd.appendChild(deleteButton);
  tr.appendChild(deleteTd);

  return tr
}

document.addEventListener("DOMContentLoaded", renderTable);