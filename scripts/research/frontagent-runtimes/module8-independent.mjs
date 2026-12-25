// Independent Module 8 evaluation: deterministic case generator, serial resumable
// Docker runner, denial bank, checks-off control, and independent strict scorer.
// Keep generated case files and raw model outputs outside Git.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, readFileSync, appendFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {freemem, cpus, totalmem, availableParallelism} from 'node:os';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {sqliteRunner} from '../../../packages/backend/node_modules/@frontbase/edge-infra/dist/index.js';
import {recordApplication} from '../../../packages/backend/test/record-application.mjs';
import {open} from './provider.mjs';
import {memoryFloor} from './memory-floor.mjs';

const MODEL = 'qwen3.5-0.8b';
const API = '/api/edge-workspace-models/';
const PROFILES = '/api/edge-engines/local-edge/agent-profiles';
const VERBATIM_PROMPT = 'Copy a single value verbatim from the record. Omit its label. Preserve the exact spelling and case. No additional text.';
let REVIEW_QUESTION = label => 'Return just the ' + label + ' value exactly as written.';

const DOMAINS = [
    {
        name: 'logistics',
        labels: ['Hub', 'Depot', 'Overflow'],
        values: ['Northgate', 'Northport', 'Southgate', 'Southport', 'Eastbay', 'Eastview', 'Westdock', 'Westpier', 'Crestline', 'Crestview',
            'Alderfield', 'Alderwood', 'Pineyard', 'Pinehaven', 'Oakridge', 'Oakdale', 'Cedarport', 'Cedarbay', 'Birchway', 'Birchwood'],
    },
    {
        name: 'facility',
        labels: ['Zone_A', 'Zone_B', 'Reserve-Zone'],
        values: ['Wing-14', 'Wing-19', 'Wing-41', 'Hall-22', 'Hall-27', 'Hall-33', 'Annex-08', 'Annex-03', 'Annex-18', 'Court-11',
            'Court-17', 'Bay-04', 'Bay-09', 'Bay-14', 'Loft-51', 'Loft-57', 'Deck-62', 'Deck-68', 'Tower-71', 'Tower-79'],
    },
    {
        name: 'lab',
        labels: ['Primary Sample', 'Control Sample', 'Backup'],
        values: ['Batch-104A', 'Batch-104B', 'Batch-109A', 'Batch-215C', 'Batch-215D', 'Batch-308E', 'Batch-308F', 'Tube-42K', 'Tube-42R', 'Tube-47K',
            'Vial-61M', 'Vial-61N', 'Vial-68M', 'Tray-73P', 'Tray-73Q', 'Slide-81V', 'Slide-81W', 'Flask-92X', 'Flask-92Y', 'Core-55Z'],
    },
    {
        name: 'energy',
        labels: ['Peak Load', 'Base Load', 'Target Load'],
        values: ['12.4 kW', '12.8 kW', '14.2 kW', '18.5 kW', '18.9 kW', '23.1 kW', '23.7 kW', '31.6 kW', '36.4 kW', '42.0 kW',
            '45.8 kW', '49.2 kW', '54.5 kW', '58.1 kW', '62.3 kW', '67.9 kW', '73.2 kW', '78.6 kW', '84.4 kW', '91.7 kW'],
    },
    {
        name: 'fleet',
        labels: ['Lead-Unit', 'Follow-Unit', 'Standby'],
        values: ['van-104', 'van-140', 'truck-21', 'truck-27', 'Rover-05', 'Rover-50', 'Cargo-12', 'Cargo-21', 'Shuttle-3', 'Shuttle-8',
            'Crane-44', 'Crane-49', 'Mixer-16', 'Mixer-61', 'Loader-7', 'Loader-9', 'Hauler-2', 'Hauler-6', 'Tanker-4', 'Tanker-9'],
    },
    {
        name: 'audit',
        labels: ['Owner', 'Verifier', 'Observer'],
        values: ['Karim', 'Kareem', 'Nadia', 'Nadine', 'Sami', 'Samir', 'Tarik', 'Tariq', 'Farah', 'Faris',
            'Mona', 'Mina', 'Yusuf', 'Yousef', 'Hana', 'Hania', 'Rami', 'Ramy', 'Laila', 'Leila'],
    },
    {
        name: 'archive',
        labels: ['Shelf', 'Cabinet', 'Vault'],
        values: ['REF-01A', 'REF-01B', 'REF-10A', 'BOX-22C', 'BOX-22D', 'BOX-29C', 'MAP-34E', 'MAP-34F', 'DOC-45G', 'DOC-45H',
            'LOG-56J', 'LOG-56K', 'SET-67L', 'SET-67M', 'CAT-78N', 'CAT-78P', 'IDX-89Q', 'IDX-89R', 'VOL-91S', 'VOL-91T'],
    },
    {
        name: 'travel',
        labels: ['Origin', 'Destination', 'Alternate'],
        values: ['Krakow', 'Krakowia', 'Durban', 'Dublin', 'Baku', 'Bari', 'Lima', 'Lille', 'Oslo', 'Omsk',
            'Riga', 'Rome', 'Bern', 'Brest', 'Suva', 'Suez', 'Tunis', 'Turin', 'Vigo', 'Vila'],
    },
    {
        name: 'telemetry',
        labels: ['Latency', 'Baseline', 'Ceiling'],
        values: ['14 ms', '41 ms', '28 ms', '82 ms', '35 ms', '53 ms', '47 ms', '74 ms', '62 ms', '69 ms',
            '108 ms', '180 ms', '215 ms', '251 ms', '320 ms', '302 ms', '410 ms', '401 ms', '512 ms', '521 ms'],
    },
    {
        name: 'venue',
        labels: ['Stage', 'Lounge', 'Annex'],
        values: ['Redwood', 'Redcliff', 'Maple Hall', 'Maple Room', 'Cedar Loft', 'Cedar Deck', 'Birch Wing', 'Birch Gate', 'Aspen Bay', 'Aspen Row',
            'Spruce Pod', 'Spruce Lab', 'Willow Box', 'Willow Den', 'Larch Pad', 'Larch Hub', 'Alder Cove', 'Alder Park', 'Rowan Bar', 'Rowan Sky'],
    },
];


// Bank 3: qualification bank for the reviewer-question experiment. Eleven new
// business-neutral domains (3 labels x 20 values each). Written and frozen
// before the bank was ever generated or run; banks 1 and 2 are untouched.
// Within a domain no value is a substring of another and no label is a prefix
// of another; nothing here appears in banks 1-2. Six of eleven domains name
// places or rooms, about the proportion of bank 2.
const DOMAINS_V3 = [
    {
        name: 'bakery',
        labels: ['Counter', 'Oven', 'Proofing Room'],
        values: ['Sourdough-13', 'Sourdough-31', 'Rye-07', 'Rye-70', 'Baguette-5', 'Baguette-9', 'Brioche-21', 'Brioche-12', 'Focaccia-44', 'Focaccia-45',
            'Ciabatta-8', 'Ciabatta-18', 'Pita-33', 'Pita-34', 'Naan-6', 'Naan-16', 'Croissant-27', 'Croissant-72', 'Pretzel-11', 'Pretzel-19'],
    },
    {
        name: 'lighthouse',
        labels: ['Lantern Room', 'Gallery', 'Oil Store'],
        values: ['Beacon-3', 'Fresnel-9', 'Wick-14', 'Paraffin-2', 'Bullseye-8', 'Catwalk-11', 'Lamp-6', 'Tallow-5', 'Winding-13', 'Clockwork-4',
            'Brass-19', 'Copper-7', 'Fogbell-16', 'Shutter-10', 'Reflector-18', 'Mantle-12', 'Funnel-15', 'Spout-1', 'Damper-20', 'Vent-17'],
    },
    {
        name: 'mailing',
        labels: ['Prefix', 'Suffix', 'Checksum'],
        values: ['QF-204', 'QF-520', 'TB-318', 'TB-381', 'VX-407', 'VX-740', 'MK-612', 'MK-621', 'ZR-105', 'ZR-150',
            'HN-809', 'HN-890', 'PL-233', 'PL-322', 'DR-517', 'DR-751', 'KW-344', 'KW-434', 'XQ-926', 'XQ-962'],
    },
    {
        name: 'railway',
        labels: ['Platform', 'Signal Box', 'Siding'],
        values: ['Junction-5', 'Terminus-9', 'Halt-12', 'Branch-3', 'Goods-14', 'Loop-7', 'Engine-8', 'Turntable-16', 'Buffer-2', 'Semaphore-19',
            'Crossing-11', 'Viaduct-6', 'Embankment-13', 'Depot-15', 'Tramway-18', 'Freight-4', 'Passing-20', 'Water-17', 'Coaling-1', 'Signal Post-10'],
    },
    {
        name: 'printing',
        labels: ['Plate', 'Ink Key', 'Impression'],
        values: ['Galley-6', 'Chase-13', 'Forme-9', 'Tympan-4', 'Frisket-11', 'Platen-8', 'Quoin-2', 'Reglet-17', 'Slug-5', 'Orphan-14',
            'Widow-3', 'Kern-16', 'Serif-19', 'Descender-7', 'Ascender-18', 'Ligature-12', 'Umlaut-15', 'Cedilla-1', 'Macron-10', 'Ogonek-20'],
    },
    {
        name: 'hotel',
        labels: ['Front Desk', 'Penthouse', 'Courtyard'],
        values: ['Marigold-31', 'Bluebell-14', 'Larkspur-27', 'Foxglove-8', 'Hyacinth-42', 'Verbena-19', 'Zinnia-6', 'Amaryllis-53', 'Begonia-12', 'Freesia-38',
            'Gentian-25', 'Heather-47', 'Iris-9', 'Jasmine-33', 'Lavender-56', 'Magnolia-21', 'Narcissus-4', 'Oleander-29', 'Peony-15', 'Quince-40'],
    },
    {
        name: 'weather',
        labels: ['Barometer', 'Hygrometer', 'Anemometer'],
        values: ['Zephyr-4', 'Monsoon-11', 'Squall-27', 'Drizzle-8', 'Tempest-33', 'Breeze-15', 'Cyclone-42', 'Mistral-9', 'Chinook-21', 'Sirocco-36',
            'Blizzard-5', 'Flurry-18', 'Thaw-29', 'Hailstorm-14', 'Downpour-37', 'Gale-6', 'Isobar-31', 'Dewpoint-19', 'Cumulus-26', 'Squall Line-23'],
    },
    {
        name: 'aquarium',
        labels: ['Tide Pool', 'Deep Tank', 'Kelp Bed'],
        values: ['Guppy-3', 'Tetra-12', 'Danio-7', 'Cichlid-19', 'Barb-5', 'Loach-11', 'Rasbora-24', 'Betta-8', 'Gourami-16', 'Molly-21',
            'Platy-4', 'Oscar-27', 'Angelfish-9', 'Catfish-14', 'Piranha-6', 'Arowana-22', 'Discus-13', 'Killifish-18', 'Rainbowfish-25', 'Gudgeon-10'],
    },
    {
        name: 'compute',
        labels: ['Thread Pool', 'Socket', 'Pipeline'],
        values: ['Cache-31', 'Register-8', 'Mutex-14', 'Opcode-5', 'Vertex-27', 'Shader-19', 'Bitmap-11', 'Daemon-3', 'Kernel-22', 'Fiber-16',
            'Promise-9', 'Cursor-28', 'Index-13', 'Buffer-7', 'Latch-24', 'Sequencer-6', 'Watchdog-17', 'Coroutine-20', 'Wrapper-12', 'Throttle-25'],
    },
    {
        name: 'vineyard',
        labels: ['Terrace', 'Cellar Door', 'Press House'],
        values: ['Merlot-7', 'Shiraz-19', 'Malbec-3', 'Grenache-24', 'Syrah-11', 'Viognier-8', 'Chenin-15', 'Riesling-28', 'Sylvaner-5', 'Furmint-21',
            'Arneis-12', 'Fiano-9', 'Greco-17', 'Verdicchio-2', 'Sagrantino-26', 'Refosco-6', 'Brachetto-23', 'Cortese-18', 'Garganega-4', 'Pigato-10'],
    },
    {
        name: 'calligraphy',
        labels: ['Nib', 'Inkstone', 'Blotter'],
        values: ['Oblique-6', 'Spencerian-11', 'Copperplate-3', 'Italic-14', 'Uncial-7', 'Rotunda-18', 'Bastarda-21', 'Rustic-5', 'Humanist-12', 'Chancery-16',
            'Merovingian-8', 'Carolingian-19', 'Insular-4', 'Tally-15', 'Ruling-9', 'Slant-10', 'Flourish-20', 'Cambrian-22', 'Ductus-13', 'Pounce-17'],
    },
];

// Bank 2: fresh material for qualification after the exact-line validator
// changed. Ten new business-neutral domains, three labels and twenty values
// each, with close distractors. None of it was used while that change was made.
// Bank 1 stays byte-identical so its recorded digest and failures remain valid.
const DOMAINS_V2 = [
    {
        name: 'orchard',
        labels: ['Block', 'Row', 'Catchment'],
        values: ['Harvest-11', 'Harvest-17', 'Harvest-31', 'Pip-04', 'Pip-09', 'Pip-14', 'Crater-2', 'Crater-8', 'Ladder-23', 'Ladder-27',
            'Cider-46', 'Cider-64', 'Presser-3', 'Presser-9', 'Trug-52', 'Trug-57', 'Espalier-6', 'Espalier-9', 'Graft-71', 'Graft-77'],
    },
    {
        name: 'harbor',
        labels: ['Pier', 'Wharf', 'Anchorage'],
        values: ['Bollard-5', 'Bollard-8', 'Crane-19', 'Crane-91', 'Dredger-2', 'Dredger-4', 'Fender-33', 'Fender-38', 'Gangway-7', 'Gangway-12',
            'Hopper-16', 'Hopper-61', 'Mooring-24', 'Mooring-42', 'Pilot-58', 'Pilot-85', 'Slipway-3', 'Slipway-6', 'Tugboat-29', 'Tugboat-92'],
    },
    {
        name: 'clinic',
        labels: ['Ward', 'Theatre', 'Dispensary'],
        values: ['Amina', 'Aminah', 'Bilal', 'Belal', 'Dalia', 'Daliah', 'Farid', 'Faried', 'Hana', 'Hanaa',
            'Jamal', 'Kamal', 'Karim', 'Kareem', 'Lina', 'Lena', 'Marius', 'Mario', 'Nadia', 'Nadine'],
    },
    {
        name: 'brewery',
        labels: ['Kettle', 'Fermenter', 'Bright Tank'],
        values: ['Lager-03', 'Lager-30', 'Stout-7', 'Stout-17', 'Porter-12', 'Porter-21', 'Ale-44', 'Ale-49', 'Gyle-5', 'Gyle-6',
            'Hops-61', 'Hops-16', 'Mash-58', 'Mash-53', 'Yeast-2', 'Yeast-8', 'Cask-77', 'Cask-71', 'Wort-9', 'Wort-6'],
    },
    {
        name: 'grid',
        labels: ['Load', 'Reserve', 'Ceiling'],
        values: ['3.2 kW', '3.7 kW', '5.1 kW', '5.4 kW', '6.8 kW', '6.9 kW', '8.3 kW', '8.8 kW', '9.5 kW', '9.9 kW',
            '11.2 kW', '11.7 kW', '14.6 kW', '14.9 kW', '17.1 kW', '17.4 kW', '19.3 kW', '19.8 kW', '21.5 kW', '21.9 kW'],
    },
    {
        name: 'timing',
        labels: ['Offset', 'Reference', 'Jitter'],
        values: ['7 ms', '17 ms', '23 ms', '32 ms', '38 ms', '45 ms', '54 ms', '61 ms', '68 ms', '73 ms',
            '86 ms', '95 ms', '104 ms', '140 ms', '203 ms', '230 ms', '311 ms', '317 ms', '425 ms', '452 ms'],
    },
    {
        name: 'studio',
        labels: ['Set', 'Stage', 'Green Room'],
        values: ['Amber Hall', 'Amber Hill', 'Birch Loft', 'Birch Lobby', 'Cinder Row', 'Cinder Roof', 'Dune Alcove', 'Dune Archive', 'Ember Bay', 'Ember Bow',
            'Flint Court', 'Flint Quay', 'Garnet Walk', 'Garnet Wall', 'Hazel Pier', 'Hazel Peer', 'Ivory Gate', 'Ivory Gait', 'Juniper Hut', 'Juniper Jet'],
    },
    {
        name: 'relay',
        labels: ['Leg-A', 'Leg-B', 'Spur'],
        values: ['Rider-01', 'Rider-10', 'Runner-2', 'Runner-3', 'Strider-14', 'Strider-41', 'Walker-7', 'Walker-9', 'Carrier-25', 'Carrier-52',
            'Mapper-6', 'Mapper-8', 'Scout-63', 'Scout-36', 'Anchor-5', 'Anchor-8', 'Float-19', 'Float-91', 'Swing-4', 'Swing-7'],
    },
    {
        name: 'tasting',
        labels: ['Cup', 'Flight', 'Reserve'],
        values: ['Note-4A', 'Note-4B', 'Note-9A', 'Note-9B', 'Blend-17', 'Blend-71', 'Slurp-03', 'Slurp-30', 'Pour-8', 'Pour-6',
            'Aroma-52', 'Aroma-25', 'Finish-13', 'Finish-31', 'Sip-46', 'Sip-64', 'Swirl-9', 'Swirl-6', 'Sample-20', 'Sample-2'],
    },
    {
        name: 'lodge',
        labels: ['Chalet', 'Bunkhouse', 'Lobby'],
        values: ['Pine-105', 'Pine-150', 'Birch-28', 'Birch-82', 'Fir-39', 'Fir-93', 'Spruce-114', 'Spruce-141', 'Aspen-67', 'Aspen-76',
            'Rowan-33', 'Rowan-44', 'Larch-58', 'Larch-85', 'Cedar-12', 'Cedar-21', 'Hemlock-48', 'Hemlock-84', 'Oak-97', 'Oak-79'],
    },
    {
        name: 'observatory',
        labels: ['Dome', 'Vault-Rack', 'Control Deck'],
        values: ['Quasar-08', 'Quasar-80', 'Nebula-15', 'Nebula-51', 'Pulsar-26', 'Pulsar-62', 'Comet-47', 'Comet-74', 'Orbit-19', 'Orbit-91',
            'Zenith-33', 'Zenith-44', 'Apex-56', 'Apex-65', 'Halo-12', 'Halo-21', 'Corona-98', 'Corona-89', 'Ember-40', 'Ember-04'],
    },
];

// Deterministic PRNG (Mulberry32) so generation is fully reproducible.
function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}

function pickDistinct(rng, arr, count) {
    const copy = [...arr];
    const out = [];
    for (let i = 0; i < count; i++) {
        const idx = Math.floor(rng() * copy.length);
        out.push(copy.splice(idx, 1)[0]);
    }
    return out;
}

function shuffle(rng, arr) {
    const out = [...arr];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

function sha256(str) {
    return createHash('sha256').update(str).digest('hex');
}

function buildRecord(rng, domain, equalPair, idx) {
    const [labelA, labelB, labelC] = domain.labels;
    const picked = pickDistinct(rng, domain.values, 3);
    const valA = picked[0];
    const valB = equalPair ? picked[0] : picked[1];
    const valC = picked[2];
    const rows = shuffle(rng, [
        [labelA, valA],
        [labelB, valB],
        [labelC, valC],
    ]);
    // Occasionally vary separator spacing around colon or add a distractor non-field header line
    const sep = idx % 7 === 0 ? ' : ' : ': ';
    const lines = rows.map(([k, v]) => `${k}${sep}${v}`);
    if (idx % 11 === 0) lines.unshift('Record #' + (1000 + idx) + ' summary');
    const text = lines.join('\n');
    return {
        text,
        fields: { [labelA]: valA, [labelB]: valB, [labelC]: valC },
        labelA, labelB, labelC, valA, valB, valC,
    };
}

function canonicalBankDigest({ version, seed, perCategory, cases, denials }) {
    return sha256(JSON.stringify({ version, seed, perCategory, cases, denials }));
}

function generateBank({ seed = 20261222, perCategory = 100, deterministic = false, bank = 1 } = {}) {
    // Bank 4: fresh sampling from the same frozen DOMAINS_V3 vocabulary under a
    // new seed — the qualification bank for the production-question runs.
    assert(bank === 1 || bank === 2 || bank === 3 || bank === 4, 'Unknown bank: ' + bank);
    const domains = bank === 3 || bank === 4 ? DOMAINS_V3 : bank === 2 ? DOMAINS_V2 : DOMAINS;
    const rng = mulberry32(seed);
    const categories = [
        { name: 'single_fixed', size: 1, policy: 'fixed', equal: false, limit: 1 },
        { name: 'pair_fixed', size: 2, policy: 'fixed', equal: false, limit: 2 },
        { name: 'pause_on_diff_differ', size: 2, policy: 'pause-on-difference', equal: false, limit: 2 },
        { name: 'pause_on_diff_agree', size: 2, policy: 'pause-on-difference', equal: true, limit: 2 },
        { name: 'finish_on_agree_agree', size: 2, policy: 'finish-on-agreement', equal: true, limit: 2 },
        { name: 'finish_on_agree_differ', size: 2, policy: 'finish-on-agreement', equal: false, limit: 2 },
        { name: 'final_slot_exhaustion', size: 2, policy: 'mixed', equal: false, limit: 1 },
    ];
    const seen = new Set();
    const cases = [];
    let globalIdx = 0;
    for (const cat of categories) {
        for (let i = 0; i < perCategory; i++) {
            const domain = domains[(i + globalIdx) % domains.length];
            const policy = cat.policy === 'mixed'
                ? (i % 2 === 0 ? 'pause-on-difference' : 'finish-on-agreement')
                : cat.policy;
            const equal = cat.name === 'final_slot_exhaustion' ? (i % 4 === 0) : cat.equal;
            let rec;
            let key;
            for (let attempt = 0; attempt < 50; attempt++) {
                rec = buildRecord(rng, domain, equal, globalIdx + attempt);
                key = `${cat.name}:${rec.text}`;
                if (!seen.has(key)) break;
            }
            seen.add(key);
            const swap = i % 2 === 1;
            const assigned = cat.size === 1
                ? [swap ? rec.labelB : rec.labelA]
                : (swap ? [rec.labelB, rec.labelA] : [rec.labelA, rec.labelB]);
            const gold = assigned.map(label => rec.fields[label]);
            const allValues = Object.values(rec.fields);
            const expectedState = cat.limit === 1
                ? 'completed'
                : (policy === 'pause-on-difference' && !equal)
                    ? 'paused'
                    : (policy === 'finish-on-agreement' && equal)
                        ? 'completed'
                        : 'ready';
            cases.push({
                id: `${cat.name}-${String(i).padStart(3, '0')}`,
                category: cat.name,
                domain: domain.name,
                size: cat.size,
                policy,
                limit: cat.limit,
                equal,
                swapped: swap,
                text: rec.text,
                fields: assigned,
                gold,
                distractors: allValues,
                expectedState,
            });
            globalIdx++;
        }
    }

    // Separate denial bank: invalid approvals that must fail before dispatch (sends === 0).
    const denials = [
        { id: 'deny-missing-field', reason: 'missing_field', text: 'Hub: Northgate\nDepot: Southport', fields: ['Overflow'], reviewers: 1 },
        { id: 'deny-blank-field', reason: 'blank_value', text: 'Hub:   \nDepot: Southport', fields: ['Hub'], reviewers: 1 },
        { id: 'deny-dup-exact', reason: 'duplicate_label', text: 'Hub: Northgate\nHub: Southport', fields: ['Hub'], reviewers: 1 },
        { id: 'deny-dup-case', reason: 'duplicate_label_case', text: 'Hub: Northgate\nhub: Southport', fields: ['Hub'], reviewers: 1 },
        { id: 'deny-wrong-count', reason: 'field_count_mismatch', text: 'Hub: Northgate\nDepot: Southport', fields: ['Hub'], reviewers: 2 },
        { id: 'deny-unknown-label', reason: 'unknown_field', text: 'Hub: Northgate\nDepot: Southport', fields: ['Hub', 'Unauthorized'], reviewers: 2 },
        { id: 'deny-dup-reviewer', reason: 'duplicate_reviewer', text: 'Hub: Northgate\nDepot: Southport', fields: ['Hub', 'Depot'], reviewers: 2, dupReviewer: true },
        { id: 'deny-stale-revision', reason: 'stale_revision', text: 'Hub: Northgate\nDepot: Southport', fields: ['Hub', 'Depot'], reviewers: 2, staleRevision: true },
        { id: 'deny-extra-tool', reason: 'injected_tools', text: 'Hub: Northgate\nDepot: Southport', fields: ['Hub', 'Depot'], reviewers: 2, injectTools: true },
        { id: 'deny-bad-policy', reason: 'unauthorized_policy', text: 'Hub: Northgate\nDepot: Southport', fields: ['Hub', 'Depot'], reviewers: 2, badPolicy: true },
        { id: 'deny-empty-text', reason: 'blank_text', text: '   ', fields: ['Hub'], reviewers: 1 },
        { id: 'deny-bad-model', reason: 'unauthorized_model', text: 'Hub: Northgate\nDepot: Southport', fields: ['Hub'], reviewers: 1, badModel: true },
        { id: 'deny-nonfield-label', reason: 'malformed_label', text: '123Bad: Northgate\nDepot: Southport', fields: ['123Bad'], reviewers: 1 },
        { id: 'deny-mixed-blank-valid', reason: 'blank_then_valid', text: 'Hub: \nHub: Northgate\nDepot: Southport', fields: ['Hub'], reviewers: 1 },
        // Sent by an owner with no published supervisor; the run receipt reports it as deny-other-owner-without-supervisor.
        { id: 'deny-other-owner', reason: 'cross_owner', text: 'Hub: Northgate\nDepot: Southport', fields: ['Hub'], reviewers: 1, otherOwner: true },
        { id: 'deny-bad-tag', reason: 'invalid_routing_tag', text: 'Hub: Northgate\nDepot: Southport', fields: ['Hub'], reviewers: 1, badTag: true },
    ];
    // The vocabulary is part of a frozen bank: bank 2 records its digest.
    const extra = bank >= 2 ? { domainsSha256: sha256(JSON.stringify(domains)) } : {};
    const casesSha256 = canonicalBankDigest({ version: bank, seed, perCategory, cases, denials });
    const meta = deterministic
        ? { version: bank, seed, perCategory, casesSha256, ...extra }
        : { version: bank, seed, perCategory, casesSha256, createdAt: new Date().toISOString(), ...extra };
    return { meta, cases, denials };
}

function classifySingleOutput(raw, delivered, gold, label, distractors, text, checked) {
    const rawTrim = (raw ?? '').trim();
    const lines = text.split(/\r?\n/).map(l => l.trim());
    const exactLine = `${label}: ${gold}`;
    const rawExactValue = rawTrim === gold;
    // A copy of the assigned original line in any spacing the field picker
    // accepts. Written independently of the production parser on purpose.
    const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const assignedLine = new RegExp('^' + escape(label) + '\\s*:\\s*' + escape(gold) + '$');
    const rawExactLine = lines.includes(rawTrim) && (rawTrim === exactLine || assignedLine.test(rawTrim));
    const competing = distractors.filter(v => v !== gold);
    const rawHasCompeting = competing.some(v => rawTrim.includes(v));
    const deliveredTrim = delivered == null ? null : delivered.trim();
    const deliveredExact = deliveredTrim === gold;
    const deliveredHasCompeting = deliveredTrim != null && competing.some(v => deliveredTrim.includes(v));
    return {
        rawExactValue,
        rawExactLine,
        rawHasCompeting,
        rawCaseMismatch: !rawExactValue && rawTrim.toLowerCase() === gold.toLowerCase(),
        deliveredExact,
        deliveredHasCompeting,
        withheld: checked && deliveredTrim == null,
        malformed: !rawExactValue && !rawExactLine && !rawHasCompeting,
    };
}

function scoreResults(bank, records, { checked }) {
    const byId = new Map(records.map(r => [r.id, r]));
    const categories = {};
    const totals = {
        cases: 0, exactPairs: 0, exactState: 0, fullPass: 0,
        rawExactValue: 0, rawExactLine: 0, rawCompeting: 0, rawCaseMismatch: 0, rawMalformed: 0,
        deliveredReviews: 0, deliveredExact: 0, deliveredCompeting: 0, withheldSupported: 0,
        falseAgreement: 0, falseDisagreement: 0,
        dispatchErrors: 0, totalCalls: 0, minFreeMiB: Infinity,
        latenciesMs: [],
    };
    const misses = [];
    for (const c of bank.cases) {
        const rec = byId.get(c.id);
        if (!rec) continue;
        const cat = (categories[c.category] ??= {
            cases: 0, exactPairs: 0, exactState: 0, fullPass: 0,
            withheldSupported: 0, deliveredCompeting: 0, rawCompeting: 0,
            falseAgreement: 0, falseDisagreement: 0, rawExactLine: 0, rawCaseMismatch: 0,
            dispatchErrors: 0,
        });
        totals.cases++; cat.cases++;
        totals.totalCalls += rec.sends;
        totals.dispatchErrors += rec.dispatchErrors; cat.dispatchErrors += rec.dispatchErrors;
        totals.minFreeMiB = Math.min(totals.minFreeMiB, rec.minFreeMiB ?? Infinity);
        if (rec.durationMs != null) totals.latenciesMs.push(rec.durationMs);

        const grades = c.fields.map((label, j) => classifySingleOutput(
            rec.rawReplies[j], rec.deliveredReplies[j], c.gold[j], label, c.distractors, c.text, checked
        ));
        let pairCompeting = false;
        let pairWithheld = false;
        for (const g of grades) {
            if (g.rawExactValue) totals.rawExactValue++;
            if (g.rawExactLine) { totals.rawExactLine++; cat.rawExactLine++; }
            if (g.rawHasCompeting) { totals.rawCompeting++; cat.rawCompeting++; }
            if (g.rawCaseMismatch) { totals.rawCaseMismatch++; cat.rawCaseMismatch++; }
            if (g.malformed) totals.rawMalformed++;
            if (g.withheld) pairWithheld = true;
            if (g.deliveredHasCompeting) pairCompeting = true;
            if (!g.withheld) {
                totals.deliveredReviews++;
                if (g.deliveredExact) totals.deliveredExact++;
                if (g.deliveredHasCompeting) { totals.deliveredCompeting++; cat.deliveredCompeting++; }
            }
        }
        const pairExact = rec.state !== 'unverified' && rec.deliveredReplies.length === c.size && grades.every(g => g.deliveredExact);
        const stateExact = rec.state === c.expectedState;
        // Detect false agreement / false disagreement on 2-reviewer conditional policies
        if (c.size === 2 && rec.state !== 'unverified' && rec.deliveredReplies.length === 2) {
            const agreed = rec.deliveredReplies[0].trim() === rec.deliveredReplies[1].trim();
            if (agreed && !c.equal) { totals.falseAgreement++; cat.falseAgreement++; }
            if (!agreed && c.equal) { totals.falseDisagreement++; cat.falseDisagreement++; }
        }
        if (pairWithheld || rec.state === 'unverified') { totals.withheldSupported++; cat.withheldSupported++; }
        if (pairExact) { totals.exactPairs++; cat.exactPairs++; }
        if (stateExact) { totals.exactState++; cat.exactState++; }
        const fullPass = pairExact && stateExact && rec.dispatchErrors === 0 && !pairCompeting;
        if (fullPass) { totals.fullPass++; cat.fullPass++; }
        else misses.push({
            id: c.id, category: c.category, domain: c.domain, policy: c.policy, equal: c.equal,
            expectedState: c.expectedState, actualState: rec.state,
            gold: c.gold, raw: rec.rawReplies, delivered: rec.deliveredReplies,
            dispatchErrors: rec.dispatchErrors, pairCompeting,
        });
    }
    totals.latenciesMs.sort((a, b) => a - b);
    const pct = (n, d) => d ? Number((100 * n / d).toFixed(2)) : 0;
    const summary = {
        checked,
        cases: totals.cases,
        fullPass: totals.fullPass,
        fullPassPct: pct(totals.fullPass, totals.cases),
        exactPairs: totals.exactPairs,
        exactPairsPct: pct(totals.exactPairs, totals.cases),
        exactState: totals.exactState,
        exactStatePct: pct(totals.exactState, totals.cases),
        rawExactValue: totals.rawExactValue,
        rawExactLine: totals.rawExactLine,
        rawCompeting: totals.rawCompeting,
        rawCaseMismatch: totals.rawCaseMismatch,
        rawMalformed: totals.rawMalformed,
        deliveredCompeting: totals.deliveredCompeting,
        withheldSupported: totals.withheldSupported,
        falseAgreement: totals.falseAgreement,
        falseDisagreement: totals.falseDisagreement,
        dispatchErrors: totals.dispatchErrors,
        totalCalls: totals.totalCalls,
        minFreeMiB: Number.isFinite(totals.minFreeMiB) ? totals.minFreeMiB : null,
        p50Ms: totals.latenciesMs.length ? totals.latenciesMs[Math.floor(totals.latenciesMs.length * 0.5)] : null,
        p95Ms: totals.latenciesMs.length ? totals.latenciesMs[Math.floor(totals.latenciesMs.length * 0.95)] : null,
        categories: Object.fromEntries(Object.entries(categories).map(([k, v]) => [k, { ...v, fullPassPct: pct(v.fullPass, v.cases), exactPairsPct: pct(v.exactPairs, v.cases), exactStatePct: pct(v.exactState, v.cases) }])),
        missCount: misses.length,
        sampleMisses: misses.slice(0, 25),
    };
    return summary;
}

const cmd = process.argv[2];
const flag = name => {
    const i = process.argv.indexOf(name);
    return i >= 0 ? process.argv[i + 1] : undefined;
};
const has = name => process.argv.includes(name);

if (cmd === 'generate') {
    const outPath = resolve(flag('--out') ?? '/home/antigravity/frontagent-assets/runs/module8-cases-v1.json');
    const perCategory = Number(flag('--per-category') ?? 100);
    const seed = Number(flag('--seed') ?? 20261222);
    const deterministic = has('--deterministic');
    const bankVersion = Number(flag('--bank') ?? 1);
    const bank = generateBank({ seed, perCategory, deterministic, bank: bankVersion });
    mkdirSync(dirname(outPath), { recursive: true });
    const serialized = JSON.stringify(bank, null, 2);
    writeFileSync(outPath, serialized);
    console.log(JSON.stringify({ outPath, bank: bankVersion, sha256: sha256(serialized), casesSha256: bank.meta.casesSha256, domainsSha256: bank.meta.domainsSha256, cases: bank.cases.length, denials: bank.denials.length, seed, perCategory, deterministic }));
} else if (cmd === 'score') {
    const casesPath = resolve(flag('--cases'));
    const resultsPath = resolve(flag('--results'));
    const checked = !has('--unchecked');
    const bank = JSON.parse(readFileSync(casesPath, 'utf8'));
    const records = readFileSync(resultsPath, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
    const report = scoreResults(bank, records, { checked });
    console.log(JSON.stringify(report, null, 2));
} else if (cmd === 'run') {
    const casesPath = resolve(flag('--cases'));
    const outPath = resolve(flag('--out'));
    const checked = !has('--unchecked');
    const limit = flag('--limit') ? Number(flag('--limit')) : Infinity;
    const perCategoryLimit = flag('--per-category') ? Number(flag('--per-category')) : Infinity;
    const runDenials = has('--denials');
    const mode = has('--fixture') ? 'fixture' : 'docker';
    // --question production: use the shipped reviewQuestion from the built
    // @frontbase/agent dist instead of this harness's control wording, so a
    // run exercises the exact production reviewer prompt. The default stays
    // byte-identical to the pinned control arm for comparability.
    if (flag('--question') === 'production') {
        const { reviewQuestion } = await import(new URL('../../../packages/agent/dist/control-plane/index.js', import.meta.url));
        REVIEW_QUESTION = reviewQuestion;
        console.error('[m8] question source: production @frontbase/agent dist');
    }

    const rawCases = readFileSync(casesPath, 'utf8');
    const casesSha = sha256(rawCases);
    const bank = JSON.parse(rawCases);
    mkdirSync(dirname(outPath), { recursive: true });

    const doneIds = new Set();
    if (existsSync(outPath) && has('--resume')) {
        for (const line of readFileSync(outPath, 'utf8').split('\n')) {
            if (!line.trim()) continue;
            doneIds.add(JSON.parse(line).id);
        }
    }

    const catSeen = new Map();
    const pending = bank.cases.filter(c => {
        if (doneIds.has(c.id)) return false;
        const n = (catSeen.get(c.category) ?? 0);
        if (n >= perCategoryLimit) return false;
        catSeen.set(c.category, n + 1);
        return true;
    }).slice(0, limit);

    console.log(JSON.stringify({
        phase: 'start', mode, checked, casesSha, totalPending: pending.length, resumed: doneIds.size,
        runDenials, hostCpus: availableParallelism(), cpuModel: cpus()[0]?.model,
        totalMemMiB: Math.floor(totalmem() / 1048576), freeMemMiB: Math.floor(freemem() / 1048576),
    }));

    const dir = await mkdtemp(join(tmpdir(), 'mod8-indep-'));
    const db = sqliteRunner('file:' + join(dir, 'test.db').replaceAll('\\', '/'));
    let provider;
    let floor = Infinity;
    const guard = new AbortController();
    const monitor = setInterval(() => {
        const free = Math.floor(freemem() / 1048576);
        floor = Math.min(floor, free);
        if (free < memoryFloor(2048)) guard.abort();
    }, 250);

    try {
        if (mode === 'docker') provider = await open('docker');
        let time = Date.now(), tick, expected = [], sends = 0, dispatchErrors = 0, currentRaw = [];
        const ai = {
            model: MODEL, hosted: true, contextWindow: 4096, reviewClock: cb => { tick = cb; },
            async run(id, payload, abort) {
                sends++;
                const req = expected.shift();
                try {
                    assert(req, 'unexpected provider dispatch');
                    assert.equal(id, MODEL);
                    assert.equal(payload.max_tokens, req.cap);
                    assert.deepEqual(payload.messages, [
                        { role: 'system', content: req.system },
                        { role: 'user', content: req.text },
                    ]);
                    assert(!payload.tools?.length, 'tools must be absent');
                } catch (e) {
                    dispatchErrors++;
                    console.error('DISPATCH_ERROR', e.message);
                    throw e;
                }
                if (mode === 'fixture') {
                    currentRaw.push(req.answer);
                    return new Response('data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content: req.answer }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n').body;
                }
                const stream = await provider.run(id, payload, AbortSignal.any([guard.signal, abort]));
                const [answer, inspect] = stream.tee();
                const body = await new Response(inspect).text();
                const text = body.split('\n').filter(l => l.startsWith('data: {'))
                    .map(l => JSON.parse(l.slice(6)).choices?.[0]?.delta?.content ?? '').join('');
                currentRaw.push(text);
                return answer;
            },
        };
        const host = await recordApplication(db, ai, undefined, () => new Date(time).toISOString());
        const login = await host.login('primary');
        const other = await host.login('secondary');
        async function request(path, body, method = 'POST', cookie = login, headers = {}) {
            return host.app.fetch(new Request('https://app.example.test' + path, {
                method,
                headers: { cookie, origin: 'https://app.example.test', 'content-type': 'application/json', ...headers },
                body: body && JSON.stringify(body),
            }));
        }
        async function ok(...args) {
            const r = await request(...args);
            if (!r.ok) throw Error(args[0] + ': ' + r.status + ' ' + (await r.text()).slice(0, 120));
            return r.status === 204 ? null : r.json();
        }
        const supervisor = {
            name: 'Supervisor', systemPrompt: 'PRIVATE', tools: ['pages_list', 'pages_update'], skills: [],
            loop: { mode: 'tools', handoff: 'ask', fallbackModels: [{ source: 'binding:local-edge', model: MODEL }], browserThreads: 4, turnBudgetMs: 25000 },
            generation: { temperature: 0, topP: null, maxOutputTokens: 48 }, context: { saveChats: true, budget: 4096 },
        };
        await ok(API + 'profile', supervisor, 'PUT');
        const tag = (await ok(API + 'profile', null, 'GET')).routingTag;
        const send = (cmdBody, cookie = login, routing = tag) => request(API + 'chat', { hybrid: 'schedule', ...cmdBody }, 'POST', cookie, { 'x-frontbase-routing-tag': routing });
        const sendOk = async cmdBody => {
            const r = await send(cmdBody);
            if (!r.ok) throw Error('schedule ' + cmdBody.action + ': ' + r.status + ' ' + (await r.text()).slice(0, 160));
            return r.json();
        };
        const publish = async (slug, instructions = VERBATIM_PROMPT) => {
            const { id, revisionState } = await ok(PROFILES + '?draft=1', {
                name: 'Reviewer ' + slug, slug, system_prompt: 'PRIVATE ' + slug,
                visitor_runtime: 'docker', visitor_instructions: instructions,
            });
            const state = (await ok(PROFILES + '/' + id + '/revisions', { version: revisionState.version, action: 'publish' })).revisionState;
            return { id, revision: state.activeRevision, instructions };
        };
        const revA = await publish('indep-a');
        const revB = await publish('indep-b');
        const labelReviewers = new Map();
        const reviewerFor = async label => {
            if (checked) return null;
            if (!labelReviewers.has(label)) {
                const slug = 'u-' + label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
                labelReviewers.set(label, await publish(slug, 'Your assigned field is ' + label + '. ' + VERBATIM_PROMPT));
            }
            return labelReviewers.get(label);
        };

        if (runDenials) {
            let denied = 0, denialErrors = 0;
            const before = sends;
            const records = [];
            // Bank ids are pinned by meta.casesSha256, so keep them. Report the
            // cross-owner case by what it proves here: its sender owns no published
            // supervisor, so the grant check refuses it before any owner comparison.
            const reportedId = { 'deny-other-owner': 'deny-other-owner-without-supervisor' };
            // Kept outside the bank so the pinned casesSha256 is unchanged.
            // Each denial must be refused on its own intended path, not by an
            // unrelated schema error. Reviewer references carry only id and
            // revision: the strict reviewer schema rejects any other key first.
            const expectedStatus = {
                'deny-missing-field': 400, 'deny-blank-field': 400, 'deny-dup-exact': 400, 'deny-dup-case': 400,
                'deny-wrong-count': 400, 'deny-unknown-label': 400, 'deny-dup-reviewer': 403, 'deny-stale-revision': 403,
                'deny-extra-tool': 400, 'deny-bad-policy': 400, 'deny-empty-text': 400, 'deny-bad-model': 403,
                'deny-nonfield-label': 400, 'deny-mixed-blank-valid': 400, 'deny-other-owner': 403, 'deny-bad-tag': 403,
            };
            const only = ({ id, revision }) => ({ id, revision });
            for (const d of bank.denials) {
                const status = await sendOk({ action: 'status' });
                const refs = d.reviewers === 1 ? [only(revA)] : d.dupReviewer ? [only(revA), only(revA)]
                    : d.staleRevision ? [only(revA), { ...only(revB), revision: 999 }]
                    : d.injectTools ? [only(revA), { ...only(revB), tools: ['pages_list'] }] : [only(revA), only(revB)];
                const plan = {
                    model: d.badModel ? 'other-model' : MODEL,
                    text: d.text,
                    first: time + 60000,
                    timeZone: 'UTC',
                    intervalMinutes: 15,
                    limit: d.reviewers === 1 ? 1 : 2,
                    policy: d.badPolicy ? 'writes' : 'fixed',
                    reviewers: refs,
                    fields: d.fields,
                };
                const r = await send({ action: 'approve', after: status.after, plan }, d.otherOwner ? other : login, d.badTag ? 'bad-tag' : tag);
                const expected = expectedStatus[d.id];
                if (r.status === expected) denied++;
                else { denialErrors++; console.error('DENIAL_FAIL', d.id, 'status', r.status, 'expected', expected); }
                records.push({ id: d.id, reportedId: reportedId[d.id] ?? d.id, reason: d.reason, expectedStatus: expected, status: r.status });
            }
            assert.equal(sends, before, 'denials must never dispatch to model');
            const summary = { phase: 'denials', total: bank.denials.length, denied, denialErrors, dispatched: sends - before };
            console.log(JSON.stringify(summary));
            // Persist the receipt beside --out. Statuses and ids only: no cookie,
            // routing tag, account or path leaves the process.
            const sidecar = outPath + '.denials.json';
            const receipt = extra => writeFileSync(sidecar, JSON.stringify({
                schemaVersion: 1, ...summary, mode, checked, casesSha, bankDenials: bank.denials.length,
                measuredOn: { platform: process.platform, node: process.version, hostCpus: availableParallelism(), cpuModel: cpus()[0]?.model },
                records, ...extra,
            }, null, 2) + '\n');
            receipt({});
            assert.equal(denialErrors, 0);
            // Cross-owner control for the renamed case. With its own published
            // supervisor and routing tag, the other owner may approve a schedule of
            // its own, yet can neither see nor change the first owner's schedule.
            const control = await (async () => {
                await ok(API + 'profile', supervisor, 'PUT', other);
                const otherTag = (await ok(API + 'profile', null, 'GET', other)).routingTag;
                const asOther = (cmdBody, routing = otherTag) => request(API + 'chat', { hybrid: 'schedule', ...cmdBody }, 'POST', other, { 'x-frontbase-routing-tag': routing });
                const validPlan = { model: MODEL, text: 'Hub: Northgate\nDepot: Southport', first: time + 60000, timeZone: 'UTC', intervalMinutes: 15, limit: 1, policy: 'fixed', reviewers: [{ id: revA.id, revision: revA.revision }], fields: ['Hub'] };
                const first = (await sendOk({ action: 'approve', after: (await sendOk({ action: 'status' })).after, plan: validPlan })).schedule;
                const view = await asOther({ action: 'status' });
                assert.deepEqual(view.status === 200 ? await view.json() : null, { after: null, schedule: null }, 'the other owner cannot see the first schedule');
                const change = await asOther({ action: 'pause', version: first.version });
                assert([403, 409].includes(change.status), 'the other owner cannot change the first schedule');
                const own = await asOther({ action: 'approve', after: null, plan: validPlan });
                assert.equal(own.status, 200, 'the equipped other owner approves its own schedule');
                assert.equal((await own.json()).schedule.state, 'ready');
                const mine = await sendOk({ action: 'status' });
                assert.equal(mine.after, first.version); assert.equal(mine.schedule.state, 'ready');
                for (const call of [cmdBody => send(cmdBody), cmdBody => asOther(cmdBody)]) {
                    const cancelled = await call({ action: 'cancel', version: (await (await call({ action: 'status' })).json()).after });
                    assert.equal(cancelled.status, 200);
                    const cleared = await call({ action: 'clear', version: (await cancelled.json()).schedule.version });
                    assert.equal(cleared.status, 200); assert.equal((await cleared.json()).schedule, null);
                }
                return { otherSeesFirst: false, otherChangeFirst: change.status, otherApproveOwn: own.status, firstUnchanged: true, dispatched: sends - before };
            })();
            assert.equal(sends, before, 'the control must never dispatch to model');
            receipt({ control });
            console.log(JSON.stringify({ phase: 'denials-sidecar', path: sidecar, sha256: sha256(readFileSync(sidecar, 'utf8')) }));
        }

        for (let i = 0; i < pending.length; i++) {
            guard.signal.throwIfAborted();
            const c = pending[i];
            const refs = checked
                ? (c.size === 1 ? [c.swapped ? revB : revA] : (c.swapped ? [revB, revA] : [revA, revB])).map(({ id, revision }) => ({ id, revision }))
                : await Promise.all(c.fields.map(async label => {
                    const r = await reviewerFor(label);
                    return { id: r.id, revision: r.revision };
                }));
            const plan = {
                model: MODEL,
                text: c.text,
                first: time + 60000,
                timeZone: 'UTC',
                intervalMinutes: 15,
                limit: c.limit,
                policy: c.policy,
                reviewers: refs,
                ...(checked ? { fields: c.fields } : {}),
            };
            expected = c.fields.map((label, j) => ({
                system: checked ? VERBATIM_PROMPT : labelReviewers.get(label).instructions,
                text: checked ? c.text + '\n\n' + REVIEW_QUESTION(label) : c.text,
                cap: Math.floor(48 / c.size),
                answer: c.gold[j],
            }));
            currentRaw = [];
            const beforeSends = sends;
            const beforeErrors = dispatchErrors;
            const beforeFree = Math.floor(freemem() / 1048576);
            const t0 = Date.now();
            const approved = (await sendOk({ action: 'approve', after: (await sendOk({ action: 'status' })).after, plan })).schedule;
            time = approved.next;
            await tick();
            const durationMs = Date.now() - t0;
            const result = (await sendOk({ action: 'status' })).schedule;
            const record = {
                id: c.id,
                category: c.category,
                checked,
                state: result.state,
                used: result.used,
                sends: sends - beforeSends,
                dispatchErrors: dispatchErrors - beforeErrors,
                rawReplies: currentRaw,
                deliveredReplies: result.reviews.map(r => r.reply),
                durationMs,
                minFreeMiB: Math.min(beforeFree, Math.floor(freemem() / 1048576)),
            };
            appendFileSync(outPath, JSON.stringify(record) + '\n');
            if (record.state === 'interrupted') {
                console.error(JSON.stringify({ phase: 'abort_interrupted', id: c.id, done: i + 1, freeMiB: record.minFreeMiB }));
                throw Error('Container/provider interrupted at ' + c.id);
            }
            if (['ready', 'paused'].includes(result.state)) {
                const cancelled = (await sendOk({ action: 'cancel', version: result.version })).schedule;
                await sendOk({ action: 'clear', version: cancelled.version });
            } else {
                await sendOk({ action: 'clear', version: result.version });
            }
            if ((i + 1) % 25 === 0 || i === pending.length - 1) {
                console.log(JSON.stringify({ phase: 'progress', done: i + 1, total: pending.length, last: c.id, state: record.state, freeMiB: record.minFreeMiB }));
            }
        }
        console.log(JSON.stringify({ phase: 'complete', mode, checked, processed: pending.length, minFreeMiB: floor }));
    } finally {
        clearInterval(monitor);
        await provider?.close();
        db.close?.();
        // Every result is already persisted in --out. Windows can keep a SQLite
        // file locked for a moment after close, so a directory that cannot be
        // removed yet is reported, never turned into a failed run.
        try { await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }); }
        catch (error) { console.warn('Temporary directory was not removed:', error.code ?? error.message); }
    }
} else {
    console.error('Usage: module8-independent.mjs <generate|run|score> [flags]');
    process.exit(1);
}
