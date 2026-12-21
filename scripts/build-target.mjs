const targets = ['all', 'docker', 'cloudflare', 'vercel', 'deno'];

// Shared by the workspace entry and cf-full's direct deploy builds.
export function buildTarget(args) {
    let selected;
    for (let i = 0; i < args.length; i++) {
        const flag = args[i];
        if (flag === '--' || flag === '--refresh-console') continue;
        if (flag !== '--target' && !flag.startsWith('--target=')) {
            throw new Error(`Unexpected build argument: ${flag}`);
        }
        if (selected !== undefined) throw new Error('Specify --target only once');
        selected = flag === '--target' ? args[++i] : flag.slice('--target='.length);
        if (!targets.includes(selected)) throw new Error(`Expected --target ${targets.join('|')}`);
    }
    return selected ?? 'all';
}
