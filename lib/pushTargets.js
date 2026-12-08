// Who gets which push: every device that switched that category on.
export function wantsCategory(sub, category) {
  return String((sub && sub.categories) || '').split(',').map((c) => c.trim()).includes(category);
}
