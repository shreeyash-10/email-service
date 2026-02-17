export function personalizeText(template, lead) {
  const customFields = safeJson(lead.custom_fields, {});
  const context = {
    email: lead.email || "",
    first_name: lead.first_name || "",
    last_name: lead.last_name || "",
    company: lead.company || "",
    ...customFields
  };

  return String(template || "").replace(/{{\s*([a-zA-Z0-9_]+)\s*}}/g, (_, key) => {
    const value = context[key];
    return value === undefined || value === null ? "" : String(value);
  });
}

export function safeJson(text, fallback) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}
