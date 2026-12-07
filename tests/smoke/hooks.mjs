export async function resolve(specifier, context, next) {
  const m = specifier.match(/firebase-(app|auth|database)\.js$/);
  if (m && (specifier.includes('vendor') || specifier.startsWith('https://'))) {
    return { url: new URL(`./fakes/firebase-${m[1]}.mjs`, import.meta.url).href, shortCircuit: true };
  }
  return next(specifier, context);
}
