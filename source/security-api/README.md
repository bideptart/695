# MyCountryMobile security-api

## Build

```bash
npm install
npm run build
npm start
```

## Deploy with PM2

```bash
npm run build
pm2 start dist/src/index.js --name mycountrymobile-security-api
pm2 save
```

For later releases, use `pm2 restart mycountrymobile-security-api --update-env`.
