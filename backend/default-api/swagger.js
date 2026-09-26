const swaggerAutogen = require('swagger-autogen');

const PORT = process.env.APP_PORT || 3000;

const doc = {
    info: {
        title: 'My Country Mobile',
        description: 'API Information for all apis implemented in main module.'
    },
    host: `localhost:${PORT}`
};

const outputFile = './swagger-output.json';
const routes = ['./src/app.ts'];

/* NOTE: If you are using the express Router, you must pass in the 'routes' only the 
root file where the route starts, such as index.js, app.js, routes.js, etc ... */

swaggerAutogen()(outputFile, routes, doc);