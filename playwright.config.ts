import {defineConfig} from '@playwright/test';
import {resolve} from 'node:path';
export default defineConfig({
  testDir:'tests/e2e',testIgnore:'extension-access.spec.ts',fullyParallel:false,workers:1,timeout:45000,
  reporter:[['list']],use:{baseURL:'http://127.0.0.1:8000',trace:'retain-on-failure',screenshot:'only-on-failure'},
  webServer:{command:'.venv/bin/python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000',url:'http://127.0.0.1:8000/api/health',reuseExistingServer:false,timeout:30000,
    env:{DATA_DIR:resolve('test-results/e2e-data'),DATABASE_URL:`sqlite:///${resolve('test-results/e2e-data/db.sqlite')}`,ALLOWED_ORIGINS:'http://127.0.0.1:8000',AI_ENABLED:'false'}}
});
