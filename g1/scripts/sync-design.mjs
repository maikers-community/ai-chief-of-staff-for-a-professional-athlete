// Copies the styles and icons of ../design into the app. Run it after the design changes: npm run design
import fs from 'node:fs';

const design = (f) => fs.readFileSync(new URL(`../../design/${f}`, import.meta.url), 'utf8');
export const fromDesign = () => ({
  'design.css': `/* Copied from design/ by npm run design. Do not edit: app-only styles are in style.css. */\n${design('tokens.css')}${design('project/components/bundle.css')}`,
  // The finished files, because their sizes are balanced against each other. Kept without the <svg> around them.
  'icons.json': `${JSON.stringify(Object.fromEntries(fs.readdirSync(new URL('../../design/icons/', import.meta.url)).filter((f) => f.endsWith('.svg')).sort()
    .map((f) => [f.slice(0, -4), design(`icons/${f}`).replace(/^<svg[^>]*>|<\/svg>\s*$/g, '')])), null, 1)}\n`,
});

if (process.argv[1] === new URL(import.meta.url).pathname) {
  for (const [name, text] of Object.entries(fromDesign())) fs.writeFileSync(new URL(`../public/${name}`, import.meta.url), text);
  console.log('Copied design.css and icons.json. Restart the app to see them.');
}
