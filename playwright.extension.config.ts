import {defineConfig} from '@playwright/test';
export default defineConfig({testDir:'tests/e2e',testMatch:'extension-access.spec.ts',workers:1,timeout:30000,reporter:'list'});
