// Applies the saved theme before first paint. Kept in its own file (no inline script) so the
// desk runs under the server's Content-Security-Policy: default-src 'self'.
try {
  if (localStorage.getItem("agentbill.theme") === "paper") document.documentElement.dataset.theme = "paper";
} catch {}
