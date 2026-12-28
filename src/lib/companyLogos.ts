// Company logos come from the sellers' own addresses. One that fails to load
// gives way to the company's initials, which the page already contains.

function showInitials(target: EventTarget | null): void {
  if (!(target instanceof HTMLImageElement)) return;
  const logo = target.closest('.co-logo');
  if (!logo) return;
  target.hidden = true;
  logo.classList.remove('pic');
}

// Load errors do not bubble, so listen while they travel down.
document.addEventListener('error', (event) => showInitials(event.target), true);
for (const image of document.querySelectorAll<HTMLImageElement>('.co-logo img')) {
  if (image.complete && image.naturalWidth === 0) showInitials(image);
}

export {};
