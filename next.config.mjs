import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveDataDirs } from './scripts/dataDirs.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const { dir: dataDir } = resolveDataDirs(root);

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export',
  webpack(config) {
    config.resolve.alias['@openbattalion-data'] = dataDir;
    return config;
  },
};

export default nextConfig;
