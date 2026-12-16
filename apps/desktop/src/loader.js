// The app calls window.showError(title, detail) if the core cannot start.
window.showError = (title, detail) => {
  document.getElementById("status").hidden = true;
  document.getElementById("error-title").textContent = title;
  document.getElementById("error-detail").textContent = detail;
  document.getElementById("error").hidden = false;
  document.getElementById("error-detail").focus();
};
