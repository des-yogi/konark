// Counts a number up from 0 when the element comes into view.
//
// Usage: add the class js-counter to any element whose text holds one number:
//   <p class="achievements__value js-counter">100+</p>
//   <span class="js-counter">> 5 000 км</span>
// Text before and after the number (+, >, %, units) is kept as it is.
// Thousands may be grouped with spaces (5 000), decimals use a dot or a comma (4,5).
// The element must hold text only: its content is replaced while counting.
// Optional: data-counter-duration="2000" — duration in ms.

const DURATION = 2000; // ms, default duration
const THRESHOLD = 0.9; // share of the element that has to be visible to start counting

const NUMBER_RE = /\d+(?:\s\d{3})*(?:[.,]\d+)?/;

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const counters = new Map(); // element -> { text, number }

// Splits the text into the part before the number, the number itself and the part after it
function parse(text) {
  const match = text.match(NUMBER_RE);

  if (!match) {
    return null;
  }

  const [raw] = match;
  const decimalSep = raw.match(/[.,]/)?.[0] ?? '';

  return {
    before: text.slice(0, match.index),
    after: text.slice(match.index + raw.length),
    value: Number.parseFloat(raw.replace(/\s/g, '').replace(',', '.')),
    decimals: decimalSep ? raw.length - raw.indexOf(decimalSep) - 1 : 0,
    decimalSep,
    groupSep: raw.match(/\d(\s)\d/)?.[1] ?? '',
  };
}

// Writes the value the same way as the original number: same decimals and separators
function format(value, { decimals, decimalSep, groupSep }) {
  const [int, frac] = value.toFixed(decimals).split('.');
  const grouped = groupSep ? int.replace(/\B(?=(\d{3})+$)/g, groupSep) : int;

  return frac ? grouped + decimalSep + frac : grouped;
}

const easeOut = (t) => 1 - (1 - t) ** 3;

function run(el) {
  const { text, number } = counters.get(el);
  const duration = Number.parseFloat(el.dataset.counterDuration) || DURATION;
  let start = null;

  const step = (time) => {
    start ??= time;

    const progress = Math.min((time - start) / duration, 1);

    if (progress < 1) {
      el.textContent = number.before + format(number.value * easeOut(progress), number) + number.after;
      requestAnimationFrame(step);
    } else {
      el.textContent = text; // the exact original text at the end
      counters.delete(el);
    }
  };

  requestAnimationFrame(step);
}

const observer = new IntersectionObserver((entries) => {
  entries.forEach(({ isIntersecting, target }) => {
    if (!isIntersecting) {
      return;
    }

    observer.unobserve(target);
    run(target);
  });
}, { threshold: THRESHOLD });

function initCounter(el) {
  const text = el.textContent;
  const number = parse(text);

  if (!number) {
    return;
  }

  counters.set(el, { text, number });
  el.textContent = number.before + format(0, number) + number.after;
  observer.observe(el);
}

// Without animation the numbers simply stay as they are in the markup
if (!reducedMotion) {
  document.querySelectorAll('.js-counter').forEach(initCounter);
}
