// Applies the saved theme before first paint. Kept in its own file (no inline script) so the
// desk runs under the server's Content-Security-Policy: default-src 'self'.
// Light ("paper") is the default: the desk is shown on a projector in a lit room.
try {
  if (localStorage.getItem("agentbill.theme") !== "carbon") document.documentElement.dataset.theme = "paper";
} catch {
  document.documentElement.dataset.theme = "paper";
}
