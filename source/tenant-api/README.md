# MyCountryMobile tenant-api

## Build

```bash
npm install
npm run build
npm start
```

## Deploy with PM2

```bash
npm run build
pm2 start dist/server.js --name mycountrymobile-tenant-api
pm2 save
```

For later releases, use `pm2 restart mycountrymobile-tenant-api --update-env`.
