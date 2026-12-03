import { defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'seamly',
    compatibilityDate: '2026-12-03',
    assets: {
      notFoundHandling: 'single-page-application',
    },
    observability: {
      enabled: true,
    },
  },
});
