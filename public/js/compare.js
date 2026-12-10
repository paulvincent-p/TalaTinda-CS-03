// If a screenshot file is missing, show a short instruction instead of a broken image.
document.querySelectorAll('img[data-missing]').forEach((img) => {
  img.addEventListener('error', () => img.replaceWith(document.createTextNode(img.dataset.missing)));
});
