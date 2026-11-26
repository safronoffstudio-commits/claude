// Progressive enhancement only — every page works without JavaScript.
document.querySelectorAll('[data-confirm]').forEach((el) => {
  el.addEventListener('submit', (event) => {
    if (!window.confirm(el.getAttribute('data-confirm'))) event.preventDefault();
  });
});

document.querySelectorAll('[data-copy]').forEach((button) => {
  button.addEventListener('click', async () => {
    const target = document.querySelector(button.getAttribute('data-copy'));
    if (!target) return;
    try {
      await navigator.clipboard.writeText(target.textContent || '');
      const label = button.textContent;
      button.textContent = 'Copied';
      setTimeout(() => (button.textContent = label), 1500);
    } catch {
      /* clipboard unavailable: the text stays selectable */
    }
  });
});

document.querySelectorAll('[data-print]').forEach((button) => {
  button.addEventListener('click', () => window.print());
});

const file = document.querySelector('input[type=file][data-filename]');
if (file) {
  file.addEventListener('change', () => {
    const out = document.querySelector(file.getAttribute('data-filename'));
    if (out && file.files && file.files[0]) out.textContent = `${file.files[0].name} (${Math.round(file.files[0].size / 1024)} KB)`;
  });
}
