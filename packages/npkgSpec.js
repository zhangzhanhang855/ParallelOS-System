/**
 * ParallelOS Packages - .npkg Format Specification
 * Schema validation, bundle packing/unpacking, and integrity hashing.
 */

export const NPKG_FORMAT = 'parallelos.npkg';
export const NPKG_SPEC_VERSION = '1.0';

export const NPKG_CATEGORIES = Object.freeze([
    'System',
    'Utilities',
    'Developer',
    'Multimedia',
    'Games',
    'Network',
    'Other'
]);

/**
 * Validate and normalize an .npkg manifest object.
 * @param {Object} manifest
 */
export function validateManifest(manifest) {
    const errors = [];
    if (!manifest || typeof manifest !== 'object') {
        return { valid: false, errors: ['Manifest must be an object'], normalized: null };
    }

    const id = String(manifest.id || '').trim();
    if (!/^[a-z0-9][a-z0-9._-]{1,63}$/.test(id)) {
        errors.push('manifest.id must match /^[a-z0-9][a-z0-9._-]{1,63}$/');
    }

    const name = String(manifest.name || '').trim();
    if (!name) errors.push('manifest.name is required');

    const version = String(manifest.version || '').trim();
    if (!/^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/.test(version)) {
        errors.push('manifest.version must follow SemVer (e.g. 1.0.0)');
    }

    const entry = String(manifest.entry || 'index.html').trim();
    if (!entry) errors.push('manifest.entry is required');

    const permissions = Array.isArray(manifest.permissions)
        ? [...new Set(manifest.permissions.map(p => String(p)))]
        : [];

    const category = NPKG_CATEGORIES.includes(manifest.category) ? manifest.category : 'Other';

    const normalized = {
        format: NPKG_FORMAT,
        specVersion: NPKG_SPEC_VERSION,
        id,
        name,
        version,
        description: String(manifest.description || '').trim(),
        author: String(manifest.author || 'Unknown').trim(),
        icon: String(manifest.icon || '📦').trim(),
        category,
        entry,
        permissions,
        window: {
            width: Number(manifest.window?.width) || 640,
            height: Number(manifest.window?.height) || 440,
            resizable: manifest.window?.resizable !== false
        },
        autostart: Boolean(manifest.autostart)
    };

    return {
        valid: errors.length === 0,
        errors,
        normalized
    };
}

/**
 * Compute SHA-256 hex digest of a UTF-8 string.
 * @param {string} text
 * @returns {Promise<string>}
 */
export async function sha256Hex(text) {
    const data = new TextEncoder().encode(String(text));
    if (typeof crypto !== 'undefined' && crypto.subtle) {
        const digest = await crypto.subtle.digest('SHA-256', data);
        return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    }
    let h = 0x811c9dc5;
    for (let i = 0; i < data.length; i++) {
        h ^= data[i];
        h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Build a portable .npkg JSON bundle string from a manifest and virtual file map.
 * @param {Object} manifest
 * @param {Record<string, string>} files Map of relative path -> UTF-8 content
 */
export async function packNpkgBundle(manifest, files = {}) {
    const check = validateManifest(manifest);
    if (!check.valid) {
        throw new Error(`Invalid .npkg manifest: ${check.errors.join('; ')}`);
    }

    const cleanFiles = {};
    const hashes = {};
    for (const [relPath, content] of Object.entries(files)) {
        const key = String(relPath).replace(/^\/+/, '');
        const text = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
        cleanFiles[key] = text;
        hashes[key] = await sha256Hex(text);
    }

    if (!Object.prototype.hasOwnProperty.call(cleanFiles, check.normalized.entry)) {
        throw new Error(`Entry file "${check.normalized.entry}" is missing from package files`);
    }

    const bundle = {
        format: NPKG_FORMAT,
        specVersion: NPKG_SPEC_VERSION,
        createdAt: new Date().toISOString(),
        manifest: check.normalized,
        checksums: hashes,
        files: cleanFiles
    };

    return JSON.stringify(bundle, null, 2);
}

/**
 * Parse and verify integrity of an .npkg bundle string or object.
 * @param {string|Object} rawBundle
 * @param {Object} [options]
 * @param {boolean} [options.verifyChecksums=true]
 */
export async function unpackNpkgBundle(rawBundle, options = {}) {
    const verify = options.verifyChecksums !== false;
    const bundle = typeof rawBundle === 'string' ? JSON.parse(rawBundle) : rawBundle;

    if (!bundle || bundle.format !== NPKG_FORMAT) {
        throw new Error('Unsupported or malformed .npkg bundle format');
    }

    const check = validateManifest(bundle.manifest);
    if (!check.valid) {
        throw new Error(`Invalid manifest in .npkg: ${check.errors.join('; ')}`);
    }

    const files = bundle.files && typeof bundle.files === 'object' ? bundle.files : {};
    if (!Object.prototype.hasOwnProperty.call(files, check.normalized.entry)) {
        throw new Error(`Missing entry file "${check.normalized.entry}" in .npkg`);
    }

    if (verify && bundle.checksums && typeof bundle.checksums === 'object') {
        for (const [filePath, expectedHash] of Object.entries(bundle.checksums)) {
            if (!Object.prototype.hasOwnProperty.call(files, filePath)) {
                throw new Error(`Checksum target missing: ${filePath}`);
            }
            const actualHash = await sha256Hex(files[filePath]);
            if (actualHash !== expectedHash) {
                throw new Error(`Checksum mismatch for ${filePath}`);
            }
        }
    }

    return {
        manifest: check.normalized,
        files,
        createdAt: bundle.createdAt || null
    };
}
