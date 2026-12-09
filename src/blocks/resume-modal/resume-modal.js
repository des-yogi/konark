import Modal from '@coreui/coreui/js/src/modal.js';

// Closes the modal that contains the successfully submitted form (any form, any modal on the page)
document.addEventListener('fetchit:success', (event) => {
  const { form } = event.detail;
  const modal = form.closest('.modal');

  if (modal) {
    Modal.getOrCreateInstance(modal).hide();
  }
});
