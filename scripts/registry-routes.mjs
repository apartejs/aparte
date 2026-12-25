/**
 * What `nginx.docs.conf` does with an address of the kits' registry, read from the file itself: its `map`, then its
 * `location`. For the test of the addresses, and for the local server that stands for the site
 * (`e2e/kits/install.mjs`): one place says where an address goes, and it is the one nginx reads.
 */

/** The file served for `uri`, as a path under the site's root: itself, or what the rule sends it to. */
export function registryFile(conf, uri) {
    const rules = /map \$uri \$aparte_kit \{([^}]*)\}/.exec(conf)?.[1];
    const rule = /location ~ (\^\(\?<up>\S+) \{\s*try_files (\S+) =404;/.exec(conf);
    if (!rules || !rule) throw new Error('nginx.docs.conf: the rule of the kits\' registry is not where it was');
    // nginx speaks PCRE, whose named groups JavaScript reads too.
    const asked = new RegExp(rule[1]).exec(uri);
    if (!asked) return uri;
    const lines = [...rules.matchAll(/^\s*(~?)(\S+)\s+(\S+);$/gm)];
    const kit = (lines.find(([, regex, key]) => regex && new RegExp(key).test(uri)) ?? lines.find(([, , key]) => key === 'default'))?.[3] ?? '';
    return rule[2].replace('$up', asked.groups?.up ?? '').replace('$aparte_kit', kit).replace('$item', asked.groups?.item ?? '');
}
