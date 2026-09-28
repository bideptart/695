# MyCountryMobile sms-api

## Build

```bash
npm install
npm run build
npm start
```

For development, use `npm run dev`.

## Deploy with PM2

```bash
npm run build
pm2 start dist/src/index.js --name mycountrymobile-sms-api
pm2 save
```

For later releases, use `pm2 restart mycountrymobile-sms-api --update-env`.
