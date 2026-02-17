const els = {
  modePill: document.getElementById("mode-pill"),
  toast: document.getElementById("toast"),
  uploadForm: document.getElementById("upload-form"),
  leadFile: document.getElementById("lead-file"),
  templateForm: document.getElementById("template-form"),
  templateId: document.getElementById("template-id"),
  templateName: document.getElementById("template-name"),
  templateSubject: document.getElementById("template-subject"),
  templateHtml: document.getElementById("template-html"),
  templateReset: document.getElementById("template-reset"),
  templatesTable: document.getElementById("templates-table"),
  leadsTable: document.getElementById("leads-table"),
  campaignsTable: document.getElementById("campaigns-table"),
  eventsTable: document.getElementById("events-table"),
  campaignForm: document.getElementById("campaign-form"),
  campaignName: document.getElementById("campaign-name"),
  campaignTemplate: document.getElementById("campaign-template"),
  randomMin: document.getElementById("random-min"),
  randomMax: document.getElementById("random-max"),
  addFollowup: document.getElementById("add-followup"),
  followupList: document.getElementById("followup-list")
};

const statusOptions = ["active", "replied", "meeting_booked", "unsubscribed", "bounced"];
let templatesCache = [];
let toastTimer = null;
const apiBase = getApiBase();

function getApiBase() {
  const configuredBase = String(window.APP_CONFIG?.API_BASE_URL || "").trim();
  if (!configuredBase) {
    return "";
  }
  return configuredBase.replace(/\/+$/, "");
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

async function api(path, options = {}) {
  const isFormData = options.body instanceof FormData;
  const response = await fetch(`${apiBase}/api${path}`, {
    ...options,
    headers: {
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error || `Request failed (${response.status})`);
  }

  return data;
}

function toast(message, isError = false) {
  els.toast.textContent = message;
  els.toast.style.background = isError ? "#7f1d1d" : "#111827";
  els.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove("show"), 2500);
}

function addFollowupRow(initial = {}) {
  const wrapper = document.createElement("div");
  wrapper.className = "followup-step";
  wrapper.innerHTML = `
    <header>
      <strong>Follow-up</strong>
      <button type="button" class="warn" data-remove="1">Remove</button>
    </header>
    <label>
      Delay after previous email (minutes)
      <input type="number" min="0" value="${escapeHtml(initial.delay_minutes ?? 1440)}" data-key="delay" required />
    </label>
    <label>
      Subject
      <input value="${escapeHtml(initial.subject ?? "Checking in, {{first_name}}")}" data-key="subject" required />
    </label>
    <label>
      HTML Body
      <textarea rows="5" data-key="html" required>${escapeHtml(
        initial.html ?? "<p>Hi {{first_name}}, following up on my previous email.</p>"
      )}</textarea>
    </label>
  `;

  wrapper.querySelector("[data-remove='1']").addEventListener("click", () => {
    wrapper.remove();
  });

  els.followupList.appendChild(wrapper);
}

function collectFollowups() {
  return Array.from(els.followupList.querySelectorAll(".followup-step")).map((node) => ({
    delay_minutes: Number(node.querySelector("[data-key='delay']").value || 0),
    subject: node.querySelector("[data-key='subject']").value,
    html: node.querySelector("[data-key='html']").value
  }));
}

function resetTemplateForm() {
  els.templateId.value = "";
  els.templateName.value = "";
  els.templateSubject.value = "";
  els.templateHtml.value = "";
}

async function loadHealth() {
  const data = await api("/health");
  els.modePill.textContent = data.simulation_mode
    ? "Simulation mode (SMTP not configured)"
    : "Live SMTP mode";
}

async function loadTemplates() {
  const rows = await api("/templates");
  templatesCache = rows;

  els.campaignTemplate.innerHTML = rows.length
    ? rows.map((t) => `<option value="${t.id}">#${t.id} - ${escapeHtml(t.name)}</option>`).join("")
    : `<option value="">No templates yet</option>`;

  els.templatesTable.innerHTML = rows
    .map(
      (t) => `
      <tr>
        <td>${t.id}</td>
        <td>${escapeHtml(t.name)}</td>
        <td>${escapeHtml(t.subject)}</td>
        <td>
          <button type="button" data-edit-template="${t.id}">Edit</button>
        </td>
      </tr>
    `
    )
    .join("");

  els.templatesTable.querySelectorAll("[data-edit-template]").forEach((button) => {
    button.addEventListener("click", () => {
      const id = Number(button.getAttribute("data-edit-template"));
      const template = templatesCache.find((t) => t.id === id);
      if (!template) {
        return;
      }

      els.templateId.value = String(template.id);
      els.templateName.value = template.name;
      els.templateSubject.value = template.subject;
      els.templateHtml.value = template.html;
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  });
}

async function loadLeads() {
  const rows = await api("/leads");
  els.leadsTable.innerHTML = rows
    .map((lead) => {
      const options = statusOptions
        .map((status) => `<option value="${status}" ${status === lead.status ? "selected" : ""}>${status}</option>`)
        .join("");

      return `
        <tr>
          <td>${lead.id}</td>
          <td>${escapeHtml(lead.email)}</td>
          <td>${escapeHtml(`${lead.first_name || ""} ${lead.last_name || ""}`.trim())}</td>
          <td>${escapeHtml(lead.company || "")}</td>
          <td>
            <select data-lead-status="${lead.id}">${options}</select>
          </td>
        </tr>
      `;
    })
    .join("");

  els.leadsTable.querySelectorAll("[data-lead-status]").forEach((select) => {
    select.addEventListener("change", async () => {
      const id = Number(select.getAttribute("data-lead-status"));
      try {
        await api(`/leads/${id}/status`, {
          method: "POST",
          body: JSON.stringify({ status: select.value })
        });
        toast("Lead status updated");
      } catch (err) {
        toast(err.message, true);
      }
    });
  });
}

function campaignStatusBadge(status) {
  if (status === "active") {
    return `<span class="badge good">active</span>`;
  }
  if (status === "paused") {
    return `<span class="badge">paused</span>`;
  }
  return `<span class="badge">draft</span>`;
}

async function loadCampaigns() {
  const rows = await api("/campaigns");
  els.campaignsTable.innerHTML = rows
    .map((campaign) => {
      const progress = `${campaign.completed_leads || 0}/${campaign.total_leads || 0}`;
      return `
        <tr>
          <td>${campaign.id}</td>
          <td>${escapeHtml(campaign.name)}</td>
          <td>${escapeHtml(campaign.template_name)}</td>
          <td>${campaignStatusBadge(campaign.status)}</td>
          <td>${progress} completed, ${campaign.pending_leads || 0} pending</td>
          <td>
            <div class="row">
              <button type="button" data-start-campaign="${campaign.id}">Start</button>
              <button type="button" class="warn" data-pause-campaign="${campaign.id}">Pause</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  els.campaignsTable.querySelectorAll("[data-start-campaign]").forEach((button) => {
    button.addEventListener("click", async () => {
      const id = Number(button.getAttribute("data-start-campaign"));
      try {
        const result = await api(`/campaigns/${id}/start`, { method: "POST" });
        toast(`Campaign started: ${result.scheduled_leads} leads scheduled`);
        await Promise.all([loadCampaigns(), loadEvents()]);
      } catch (err) {
        toast(err.message, true);
      }
    });
  });

  els.campaignsTable.querySelectorAll("[data-pause-campaign]").forEach((button) => {
    button.addEventListener("click", async () => {
      const id = Number(button.getAttribute("data-pause-campaign"));
      try {
        await api(`/campaigns/${id}/pause`, { method: "POST" });
        toast("Campaign paused");
        await loadCampaigns();
      } catch (err) {
        toast(err.message, true);
      }
    });
  });
}

async function loadEvents() {
  const rows = await api("/events?limit=100");
  els.eventsTable.innerHTML = rows
    .map(
      (event) => `
      <tr>
        <td>${new Date(event.created_at).toLocaleString()}</td>
        <td>${escapeHtml(event.campaign_name)}</td>
        <td>${escapeHtml(event.email)}</td>
        <td>${event.step}</td>
        <td>
          <span class="badge ${event.result === "sent" ? "good" : "bad"}">${escapeHtml(event.result)}</span>
        </td>
        <td>${escapeHtml(event.subject)}</td>
      </tr>
    `
    )
    .join("");
}

els.uploadForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const file = els.leadFile.files?.[0];
  if (!file) {
    toast("Please choose a CSV file", true);
    return;
  }

  const data = new FormData();
  data.append("file", file);

  try {
    const result = await api("/leads/upload", {
      method: "POST",
      body: data
    });
    toast(`Leads uploaded: ${result.upserted_rows}`);
    els.uploadForm.reset();
    await loadLeads();
  } catch (err) {
    toast(err.message, true);
  }
});

els.templateForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const payload = {
    name: els.templateName.value,
    subject: els.templateSubject.value,
    html: els.templateHtml.value
  };

  try {
    if (els.templateId.value) {
      await api(`/templates/${els.templateId.value}`, {
        method: "PUT",
        body: JSON.stringify(payload)
      });
      toast("Template updated");
    } else {
      await api("/templates", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      toast("Template created");
    }

    resetTemplateForm();
    await loadTemplates();
  } catch (err) {
    toast(err.message, true);
  }
});

els.templateReset.addEventListener("click", () => {
  resetTemplateForm();
});

els.addFollowup.addEventListener("click", () => {
  addFollowupRow();
});

els.campaignForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const templateId = Number(els.campaignTemplate.value);
  if (!Number.isInteger(templateId) || templateId <= 0) {
    toast("Create at least one template first", true);
    return;
  }

  const payload = {
    name: els.campaignName.value,
    template_id: templateId,
    random_min_seconds: Number(els.randomMin.value || 0),
    random_max_seconds: Number(els.randomMax.value || 0),
    followups: collectFollowups()
  };

  try {
    const campaign = await api("/campaigns", {
      method: "POST",
      body: JSON.stringify(payload)
    });

    toast(`Campaign created (#${campaign.id})`);
    els.campaignForm.reset();
    els.followupList.innerHTML = "";
    addFollowupRow();
    await loadCampaigns();
  } catch (err) {
    toast(err.message, true);
  }
});

async function refreshAll() {
  await Promise.all([loadHealth(), loadTemplates(), loadLeads(), loadCampaigns(), loadEvents()]);
}

async function boot() {
  addFollowupRow();

  try {
    await refreshAll();
    setInterval(() => {
      Promise.all([loadCampaigns(), loadEvents(), loadLeads()]).catch(() => {
        // Ignore background refresh errors to keep UI responsive.
      });
    }, 15000);
  } catch (err) {
    toast(err.message, true);
  }
}

boot();
