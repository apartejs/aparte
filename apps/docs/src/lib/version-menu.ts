/**
 * The version chip of the header, turned into a menu when the domain serves more than one
 * version of these docs (src/components/site/SiteHeader.astro).
 *
 * The page carries this function as text, in an inline script, only where there may be a second
 * version to name: so it reads nothing outside itself.
 *
 * @param chip the version chip, a link to its release notes
 * @param base the folder this site is served from, `/` or `/v1/`
 */
export async function versionMenu(chip: HTMLAnchorElement, base: string): Promise<void> {
    // At the root of the domain whatever the folder: an archive names the versions that came later.
    const versions: { label: string; base: string }[] = await fetch('/versions.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
    if (!Array.isArray(versions) || versions.length < 2) return;

    const page = location.pathname.startsWith(base) ? location.pathname.slice(base.length) : '';
    const menu = document.createElement('details');
    menu.className = 'site-versions';
    const summary = document.createElement('summary');
    summary.className = chip.className;
    summary.textContent = chip.textContent;
    const list = document.createElement('div');
    list.className = 'aparte-menu site-versions__list';
    const add = (label: string, href: string): HTMLAnchorElement => {
        const link = document.createElement('a');
        link.className = 'aparte-menu__item';
        link.href = href;
        link.textContent = label;
        list.append(link);
        return link;
    };
    const others: [link: HTMLAnchorElement, home: string][] = [];
    for (const version of versions) {
        const link = add(version.label, version.base + page);
        if (version.base === base) link.setAttribute('aria-current', 'true');
        else others.push([link, version.base]);
    }
    add(chip.title, chip.getAttribute('href') ?? base);
    menu.append(summary, list);
    chip.replaceWith(menu);

    // A page another version does not have: its home instead. Asked once, when the menu opens.
    menu.addEventListener('toggle', async () => {
        await Promise.all(others.map(async ([link, home]) => {
            const found = await fetch(link.href, { method: 'HEAD' }).then((r) => r.ok, () => true);
            if (!found) link.href = home;
        }));
        menu.dataset.checked = '';
    }, { once: true });
    document.addEventListener('click', (event) => { if (!menu.contains(event.target as Node)) menu.open = false; });
    menu.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || !menu.open) return;
        menu.open = false;
        summary.focus();
    });
}
