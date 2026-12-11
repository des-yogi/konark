// Maintenance page: the "Оновити" button reloads the current URL.
// A plain href="" is not used: with <base href> (MODX) it would lead to the home page.

function initPage503() {
  const button = document.querySelector('.js-page-503-reload');

  if (!button) return;

  button.addEventListener('click', (event) => {
    event.preventDefault();
    window.location.reload();
  });
}

initPage503();
