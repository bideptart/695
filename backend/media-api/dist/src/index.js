/*
 * ATTENTION: The "eval" devtool has been used (maybe by default in mode: "development").
 * This devtool is neither made for production nor for readable output files.
 * It uses "eval()" calls to create a separate source file in the browser devtools.
 * If you are trying to read the output file, select a different devtool (https://webpack.js.org/configuration/devtool/)
 * or disable the default devtool with "devtool: false".
 * If you are looking for production-ready output files, see mode: "production" (https://webpack.js.org/configuration/mode/).
 */
/******/ (() => { // webpackBootstrap
/******/ 	"use strict";
/******/ 	var __webpack_modules__ = ({

/***/ "./src/app.ts"
/*!********************!*\
  !*** ./src/app.ts ***!
  \********************/
(__unused_webpack_module, exports, __webpack_require__) {

eval("{\nvar __importDefault = (this && this.__importDefault) || function (mod) {\n    return (mod && mod.__esModule) ? mod : { \"default\": mod };\n};\nObject.defineProperty(exports, \"__esModule\", ({ value: true }));\nexports.App = void 0;\nconst express_1 = __importDefault(__webpack_require__(/*! express */ \"express\"));\nconst helmet_1 = __importDefault(__webpack_require__(/*! helmet */ \"helmet\"));\nconst hpp_1 = __importDefault(__webpack_require__(/*! hpp */ \"hpp\"));\nconst cors_1 = __importDefault(__webpack_require__(/*! cors */ \"cors\"));\nconst secret_1 = __importDefault(__webpack_require__(/*! ./config/secret */ \"./src/config/secret.ts\"));\nconst Logger_1 = __importDefault(__webpack_require__(/*! ./middleware/Logger */ \"./src/middleware/Logger.ts\"));\nconst InternalServerCall_1 = __importDefault(__webpack_require__(/*! ./middleware/InternalServerCall */ \"./src/middleware/InternalServerCall.ts\"));\nclass App {\n    constructor(routes) {\n        this.app = (0, express_1.default)();\n        this.env = secret_1.default.NODE_ENV || \"development\";\n        this.port = secret_1.default.PORT || 3013;\n        this.initMiddlewares();\n        this.initRoutes(routes);\n    }\n    listen() {\n        this.app.listen(this.port, () => {\n            return console.log(`Express is listening at http://localhost:${this.port}`);\n        });\n    }\n    async initMiddlewares() {\n        this.app.use((0, cors_1.default)());\n        this.app.use((0, hpp_1.default)());\n        this.app.use((0, helmet_1.default)());\n        this.app.use(express_1.default.json());\n        this.app.use(express_1.default.urlencoded({ extended: true }));\n        this.app.use(express_1.default.static(\"public\"));\n        this.app.use(Logger_1.default);\n        this.app.use(InternalServerCall_1.default);\n    }\n    initRoutes(routes) {\n        routes.forEach((route) => {\n            this.app.use(\"/\", route.router);\n        });\n    }\n}\nexports.App = App;\n\n\n//# sourceURL=webpack://mycountrymobile-media-api/./src/app.ts?\n}");

/***/ },

/***/ "./src/base/BaseController.ts"
/*!************************************!*\
  !*** ./src/base/BaseController.ts ***!
  \************************************/
(__unused_webpack_module, exports, __webpack_require__) {

eval("{\nObject.defineProperty(exports, \"__esModule\", ({ value: true }));\nexports.BaseController = void 0;\nconst ResponseModel_1 = __webpack_require__(/*! ./ResponseModel */ \"./src/base/ResponseModel.ts\");\nclass BaseController {\n    handleError(apiError, error, response) {\n        if ((apiError === null || apiError === void 0 ? void 0 : apiError.status) === undefined) {\n            return response.status(apiError.status).send(new ResponseModel_1.ResponseModel({\n                success: false,\n                error: {\n                    message: (error === null || error === void 0 ? void 0 : error.message) ? error === null || error === void 0 ? void 0 : error.message : apiError.message,\n                },\n            }));\n        }\n        else {\n            return response.status(apiError === null || apiError === void 0 ? void 0 : apiError.status).send(new ResponseModel_1.ResponseModel({\n                success: false,\n                error: {\n                    message: error === null || error === void 0 ? void 0 : error.message,\n                },\n            }));\n        }\n    }\n    isNull(val) {\n        if (typeof val === \"string\") {\n            val = val.trim();\n        }\n        if (val === undefined || val === null || typeof val === \"undefined\" || val === \"\" || val === \"undefined\" || typeof val === undefined) {\n            return true;\n        }\n        return false;\n    }\n}\nexports.BaseController = BaseController;\n\n\n//# sourceURL=webpack://mycountrymobile-media-api/./src/base/BaseController.ts?\n}");

/***/ },

/***/ "./src/base/ResponseModel.ts"
/*!***********************************!*\
  !*** ./src/base/ResponseModel.ts ***!
  \***********************************/
(__unused_webpack_module, exports) {

eval("{\nObject.defineProperty(exports, \"__esModule\", ({ value: true }));\nexports.ResponseModel = void 0;\nclass ResponseModel {\n    constructor({ success = true, data, error, meta }) {\n        this.success = success;\n        this.data = data;\n        this.error = error;\n        this.meta = meta;\n    }\n}\nexports.ResponseModel = ResponseModel;\n\n\n//# sourceURL=webpack://mycountrymobile-media-api/./src/base/ResponseModel.ts?\n}");

/***/ },

/***/ "./src/config/secret.ts"
/*!******************************!*\
  !*** ./src/config/secret.ts ***!
  \******************************/
(__unused_webpack_module, exports, __webpack_require__) {

eval("{\nvar __importDefault = (this && this.__importDefault) || function (mod) {\n    return (mod && mod.__esModule) ? mod : { \"default\": mod };\n};\nObject.defineProperty(exports, \"__esModule\", ({ value: true }));\nconst dotenv_1 = __importDefault(__webpack_require__(/*! dotenv */ \"dotenv\"));\ndotenv_1.default.config();\nconst config = {\n    NODE_ENV: \"development\",\n    API_NAME: process.env.API_NAME,\n    PORT: process.env.PORT,\n    WASABI_BUCKET: process.env.WASABI_BUCKET,\n    WASABI_BUCKET_REGION: process.env.WASABI_BUCKET_REGION,\n    WASABI_ENDPOINT: process.env.WASABI_ENDPOINT,\n    WASABI_KEYS: process.env.WASABI_KEYS,\n    WASABI_SECRETS: process.env.WASABI_SECRETS,\n};\nfunction parseBooleanEnvVar(value, defaultValue) {\n    if (value === undefined) {\n        return defaultValue;\n    }\n    return value.toLowerCase() === \"true\";\n}\nexports[\"default\"] = config;\n\n\n//# sourceURL=webpack://mycountrymobile-media-api/./src/config/secret.ts?\n}");

/***/ },

/***/ "./src/constants/ApiErrors.ts"
/*!************************************!*\
  !*** ./src/constants/ApiErrors.ts ***!
  \************************************/
(__unused_webpack_module, exports) {

eval("{\nObject.defineProperty(exports, \"__esModule\", ({ value: true }));\nexports.ApiErrors = void 0;\nexports.ApiErrors = {\n    ServerError: {\n        success: false,\n        status: 500,\n        message: `Internal server error`,\n    },\n    NotFound: {\n        success: false,\n        status: 404,\n        message: `Not found error`,\n    },\n    Unauthorized: {\n        success: false,\n        status: 401,\n        message: `Unauthorized error`,\n    },\n    Unexpected: {\n        success: false,\n        status: 422,\n        message: `Unexpected error`,\n    },\n};\n\n\n//# sourceURL=webpack://mycountrymobile-media-api/./src/constants/ApiErrors.ts?\n}");

/***/ },

/***/ "./src/controllers/MediaController.ts"
/*!********************************************!*\
  !*** ./src/controllers/MediaController.ts ***!
  \********************************************/
(__unused_webpack_module, exports, __webpack_require__) {

eval("{\nvar __importDefault = (this && this.__importDefault) || function (mod) {\n    return (mod && mod.__esModule) ? mod : { \"default\": mod };\n};\nObject.defineProperty(exports, \"__esModule\", ({ value: true }));\nexports.MediaController = void 0;\nconst BaseController_1 = __webpack_require__(/*! @/base/BaseController */ \"./src/base/BaseController.ts\");\nconst ResponseModel_1 = __webpack_require__(/*! @/base/ResponseModel */ \"./src/base/ResponseModel.ts\");\nconst ApiErrors_1 = __webpack_require__(/*! @/constants/ApiErrors */ \"./src/constants/ApiErrors.ts\");\nconst MediaRepository_1 = __webpack_require__(/*! @/repositories/MediaRepository */ \"./src/repositories/MediaRepository.ts\");\nconst axios_1 = __importDefault(__webpack_require__(/*! axios */ \"axios\"));\nconst path_1 = __importDefault(__webpack_require__(/*! path */ \"path\"));\nconst commonUtils_1 = __webpack_require__(/*! @/utils/commonUtils */ \"./src/utils/commonUtils.ts\");\nclass MediaController extends BaseController_1.BaseController {\n    constructor() {\n        super(...arguments);\n        this.serverVersion = async (request, response) => {\n            try {\n                return response.status(200).send(`App version: ${process.version}`);\n            }\n            catch (error) {\n                if (!super.isNull(error.HttpStatusCode)) {\n                    super.handleError(error, error, response);\n                }\n                else {\n                    super.handleError(ApiErrors_1.ApiErrors.Unexpected, error, response);\n                }\n            }\n        };\n        this.getUploadSignedUrl = async (request, response) => {\n            try {\n                const requestData = request.body;\n                const result = await MediaRepository_1.MediaRepository.getUploadSignedUrl(requestData);\n                return response.status(200).send(new ResponseModel_1.ResponseModel({\n                    success: true,\n                    data: {\n                        message: \"Success\",\n                        result,\n                    },\n                }));\n            }\n            catch (error) {\n                if (!super.isNull(error.status)) {\n                    super.handleError(error, error, response);\n                }\n                else {\n                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);\n                }\n            }\n        };\n        this.getMediaFile = async (request, response) => {\n            try {\n                const requestedParams = request === null || request === void 0 ? void 0 : request.params;\n                const result = await MediaRepository_1.MediaRepository.getPresignedUrl(requestedParams);\n                // return response.redirect(result?.url);\n                return response.status(200).send(new ResponseModel_1.ResponseModel({\n                    success: true,\n                    data: {\n                        message: \"Success\",\n                        result,\n                    },\n                }));\n            }\n            catch (error) {\n                if (!super.isNull(error.status)) {\n                    super.handleError(error, error, response);\n                }\n                else {\n                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);\n                }\n            }\n        };\n        this.getDirectMediaFile = async (request, response) => {\n            try {\n                const requestedParams = request === null || request === void 0 ? void 0 : request.params;\n                const getPresignedUrl = await MediaRepository_1.MediaRepository.getPresignedUrl(requestedParams);\n                const ext = path_1.default.extname(requestedParams === null || requestedParams === void 0 ? void 0 : requestedParams.file_name).substring(1);\n                const contentType = (0, commonUtils_1.getMimeType)(ext);\n                const res = await axios_1.default.get(getPresignedUrl === null || getPresignedUrl === void 0 ? void 0 : getPresignedUrl.url, {\n                    responseType: \"arraybuffer\",\n                });\n                /*\n                      response.setHeader(\"Content-Type\", contentType);\n                      return response.send(res.data);\n                      */\n                const result = {\n                    file: `data:${contentType};base64,${Buffer.from(res.data).toString(\"base64\")}`,\n                    content_type: contentType,\n                };\n                return response.status(200).send(new ResponseModel_1.ResponseModel({\n                    success: true,\n                    data: {\n                        message: \"Success\",\n                        result,\n                    },\n                }));\n            }\n            catch (error) {\n                if (!super.isNull(error.status)) {\n                    super.handleError(error, error, response);\n                }\n                else {\n                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);\n                }\n            }\n        };\n        this.getDefaultMediaFile = async (request, response) => {\n            try {\n                const requestedParams = request === null || request === void 0 ? void 0 : request.params;\n                const result = await MediaRepository_1.MediaRepository.getDefaultPresignedUrl(requestedParams);\n                // return response.redirect(result?.url);\n                return response.status(200).send(new ResponseModel_1.ResponseModel({\n                    success: true,\n                    data: {\n                        message: \"Success\",\n                        result,\n                    },\n                }));\n            }\n            catch (error) {\n                if (!super.isNull(error.status)) {\n                    super.handleError(error, error, response);\n                }\n                else {\n                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);\n                }\n            }\n        };\n        this.deleteFile = async (request, response) => {\n            try {\n                const requestData = request.body;\n                const result = await MediaRepository_1.MediaRepository.deleteFile(requestData);\n                return response.status(200).send(new ResponseModel_1.ResponseModel({\n                    success: true,\n                    data: {\n                        message: \"Success\",\n                        result,\n                    },\n                }));\n            }\n            catch (error) {\n                if (!super.isNull(error.status)) {\n                    super.handleError(error, error, response);\n                }\n                else {\n                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);\n                }\n            }\n        };\n        this.getBucketSize = async (request, response) => {\n            try {\n                const requestData = request.body;\n                const result = await MediaRepository_1.MediaRepository.getBucketSize(requestData);\n                return response.status(200).send(new ResponseModel_1.ResponseModel({\n                    success: true,\n                    data: {\n                        message: \"Success\",\n                        result,\n                    },\n                }));\n            }\n            catch (error) {\n                if (!super.isNull(error.status)) {\n                    super.handleError(error, error, response);\n                }\n                else {\n                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);\n                }\n            }\n        };\n    }\n}\nexports.MediaController = MediaController;\n\n\n//# sourceURL=webpack://mycountrymobile-media-api/./src/controllers/MediaController.ts?\n}");

/***/ },

/***/ "./src/exceptions/HttpException.ts"
/*!*****************************************!*\
  !*** ./src/exceptions/HttpException.ts ***!
  \*****************************************/
(__unused_webpack_module, exports) {

eval("{\nvar _a;\nObject.defineProperty(exports, \"__esModule\", ({ value: true }));\nexports.HttpException = void 0;\nclass HttpException extends Error {\n    constructor(status, message) {\n        super(message);\n        this.status = status;\n        this.message = message;\n    }\n}\nexports.HttpException = HttpException;\n_a = HttpException;\nHttpException.showErrorMessage = async (status, message, res) => {\n    return res.status(status).json({ success: false, error: { message: message } });\n};\n\n\n//# sourceURL=webpack://mycountrymobile-media-api/./src/exceptions/HttpException.ts?\n}");

/***/ },

/***/ "./src/middleware/InternalServerCall.ts"
/*!**********************************************!*\
  !*** ./src/middleware/InternalServerCall.ts ***!
  \**********************************************/
(__unused_webpack_module, exports) {

eval("{\nObject.defineProperty(exports, \"__esModule\", ({ value: true }));\n/* Who is allowed to reach media-api at all.\n *\n * media-api carries NO user identity: default-api calls it over loopback with\n * no Authorization header (see default-api services/MediaApiService.js, which\n * builds `http://localhost:${MEDIA_PORT}/api/v1/...` and attaches none), so the\n * per-file \"may this person hear THIS file\" decision cannot live here. It lives\n * in default-api's mediaRoute - RequirePermission\n * \"reports.action.call_recording_listen\" plus the company-ownership check on the\n * uuid in the path - and is proven working. This gate's whole job is therefore\n * narrower and absolute: let ONLY the internal caller in, so that default-api's\n * authorisation is the only way a recording is ever served.\n *\n * Why this was rewritten (P0-5, 19-20 September 2026)\n * ---------------------------------------------------\n * The previous version trusted `req.hostname`, which express derives from the\n * client-supplied Host header. Anyone who could reach the port needed only\n * `Host: localhost` to pass it. Proven on 181 (104.194.8.181) on 20 Sep: a\n * request arriving on a NON-loopback source address carrying `Host: localhost`\n * returned 200 and a presigned Wasabi URL, while the same request with\n * `Host: evil.example` returned 403 - so the header, not the caller, was the\n * gate.\n *\n * The fix reads the REAL peer of the TCP connection, which the client cannot\n * forge. `trust proxy` and X-Forwarded-For are deliberately NOT consulted:\n * nothing proxies media-api (nginx -T on 181 proxies :3005 zero times, control\n * :3000 = 4), so believing a forwarding header here would re-open the same hole\n * in a new spelling.\n *\n * LOOPBACK ONLY, and that is a deliberate narrowing of an earlier draft\n * ---------------------------------------------------------------------\n * An earlier version of this fix also admitted 10/8, 172.16/12 and 192.168/16.\n * That was wrong. The iptables chain MCM-APP-PORTS on 181 already DROPs new\n * connections to 3005 from the internet but PERMITS 172.16/12 - which is where\n * this box's docker bridges live, including two third-party containers. So\n * admitting the private ranges would have closed the case the firewall already\n * closes and left open the case it does not.\n *\n * Nothing legitimate is lost. Twelve days of media-api's own request log\n * (2026-09-09..2026-09-20, ~41,000 requests) show every request that SUCCEEDED\n * arriving as `localhost:3005` or `127.0.0.1:3005`; every other Host value in\n * those logs was an internet scanner or a deliberate probe and was already\n * refused 403. default-api and chat-api are both configured for loopback, and\n * FreeSWITCH and LiveKit run on the docker `host` network, so they would reach\n * this service as loopback too.\n *\n * Refusals are logged once per distinct peer per 10 minutes, so a legitimate\n * caller broken by this change shows up in `pm2 logs media-api` within seconds\n * instead of failing silently inside a phone call.\n */\n/* Loopback only: ::1, 127.0.0.0/8, and their IPv4-mapped IPv6 spellings.\n   Anchored, so a public address merely containing \"127.\" cannot match. */\nconst INTERNAL_PEER = /^(?:::1|(?:::ffff:)?127\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3})$/;\nconst REFUSAL_LOG_WINDOW_MS = 10 * 60 * 1000;\nconst MAX_TRACKED_PEERS = 256;\nconst refusedPeerSeenAt = new Map();\nconst logRefusal = (peer, req) => {\n    var _a;\n    try {\n        const now = Date.now();\n        if (now - (refusedPeerSeenAt.get(peer) || 0) < REFUSAL_LOG_WINDOW_MS)\n            return;\n        if (refusedPeerSeenAt.size > MAX_TRACKED_PEERS)\n            refusedPeerSeenAt.clear();\n        refusedPeerSeenAt.set(peer, now);\n        console.warn(`MCM_MEDIA_PEER_GATE_V1 refused peer=${peer || \"<none>\"}` +\n            ` host=${String(((_a = req === null || req === void 0 ? void 0 : req.headers) === null || _a === void 0 ? void 0 : _a.host) || \"<none>\")}` +\n            ` url=${String((req === null || req === void 0 ? void 0 : req.originalUrl) || (req === null || req === void 0 ? void 0 : req.url) || \"<none>\")}`);\n    }\n    catch (e) {\n        /* logging must never be able to refuse or admit a request */\n    }\n};\nconst InternalServerCall = (req, res, next) => {\n    var _a;\n    const peer = String(((_a = req.socket) === null || _a === void 0 ? void 0 : _a.remoteAddress) || \"\").trim();\n    if (peer && INTERNAL_PEER.test(peer)) {\n        next();\n    }\n    else {\n        logRefusal(peer, req);\n        return res.status(403).json({\n            error: {\n                message: \"Access forbidden: requests only allowed from internal server\",\n            },\n        });\n    }\n};\nexports[\"default\"] = InternalServerCall;\n\n\n//# sourceURL=webpack://mycountrymobile-media-api/./src/middleware/InternalServerCall.ts?\n}");

/***/ },

/***/ "./src/middleware/Logger.ts"
/*!**********************************!*\
  !*** ./src/middleware/Logger.ts ***!
  \**********************************/
(__unused_webpack_module, exports, __webpack_require__) {

eval("{\nvar __importDefault = (this && this.__importDefault) || function (mod) {\n    return (mod && mod.__esModule) ? mod : { \"default\": mod };\n};\nObject.defineProperty(exports, \"__esModule\", ({ value: true }));\nconst fs_1 = __importDefault(__webpack_require__(/*! fs */ \"fs\"));\nconst path_1 = __importDefault(__webpack_require__(/*! path */ \"path\"));\nconst Logger = (req, res, next) => {\n    const isoDate = new Date().toISOString();\n    const ymdDate = isoDate.substring(0, 10);\n    const logDir = path_1.default.join(__dirname, \"../../logs\");\n    if (!fs_1.default.existsSync(logDir)) {\n        fs_1.default.mkdirSync(logDir, { recursive: true });\n    }\n    const logFilePath = path_1.default.join(logDir, `requests-${ymdDate}.log`);\n    // Log request details\n    const logRequestDetails = () => {\n        const requestBodyForLog = Object.assign({}, req.body);\n        // const requestHeaderForLog = { ...req.headers };\n        if (requestBodyForLog === null || requestBodyForLog === void 0 ? void 0 : requestBodyForLog.password) {\n            requestBodyForLog.password = \"*****\";\n        }\n        /*\n        if (requestHeaderForLog?.authorization) { requestHeaderForLog.authorization = '*****'; }\n        const log = `[${new Date().toISOString()}] Request: ${req.method} ${req.headers.host}${req.url} - Body: ${JSON.stringify(requestBodyForLog)} - Headers: ${JSON.stringify(requestHeaderForLog)}\\n`;\n        */\n        if (req.url !== \"/api/v1/view-logs\") {\n            const log = `[${new Date().toISOString()}] Request: ${req.method} ${req.headers.host}${req.url} - Body: ${JSON.stringify(requestBodyForLog)}\\n`;\n            fs_1.default.appendFileSync(logFilePath, log);\n        }\n    };\n    // Log response details\n    const logResponseDetails = (statusCode, responseBody) => {\n        if (req.url !== \"/api/v1/view-logs\") {\n            // A signed media URL in the log lets any reader fetch the audio without signing in.\n            const safeBody = String(responseBody !== null && responseBody !== void 0 ? responseBody : \"\").indexOf(\"X-Amz-Signature\") === -1 ? responseBody : \"<signed media url redacted>\";\n            const log = `[${new Date().toISOString()}] Response: ${statusCode} - Body: ${safeBody}\\n\\n`;\n            fs_1.default.appendFileSync(logFilePath, log);\n        }\n    };\n    logRequestDetails();\n    let oldEnd = res.end;\n    res.end = function (body) {\n        logResponseDetails(res.statusCode, body);\n        return oldEnd.apply(res, arguments);\n    };\n    /*\n    const originalSend = res.send;\n    res.send = function (body: any) {\n        logResponseDetails(res.statusCode, body);\n        \n        return originalSend.apply(this, arguments as any);\n    };\n    */\n    next();\n};\nexports[\"default\"] = Logger;\n\n\n//# sourceURL=webpack://mycountrymobile-media-api/./src/middleware/Logger.ts?\n}");

/***/ },

/***/ "./src/middleware/Validator.ts"
/*!*************************************!*\
  !*** ./src/middleware/Validator.ts ***!
  \*************************************/
(__unused_webpack_module, exports) {

eval("{\nObject.defineProperty(exports, \"__esModule\", ({ value: true }));\nconst Validator = (schema, property) => {\n    return async (req, res, next) => {\n        var _a;\n        try {\n            await schema.validateAsync(req[property], {\n                abortEarly: false,\n            });\n            next();\n        }\n        catch (error) {\n            const errors = error.details\n                ? error.details[0].message\n                : (_a = error === null || error === void 0 ? void 0 : error.message) === null || _a === void 0 ? void 0 : _a.replace(/\\s?\\(.*\\)/g, \"\"); // replace(/\\s?\\(.*\\)/g, '') used for remove parentheses of DB validations word\n            res.status(422).json({ error: { message: errors } });\n        }\n    };\n};\nexports[\"default\"] = Validator;\n\n\n//# sourceURL=webpack://mycountrymobile-media-api/./src/middleware/Validator.ts?\n}");

/***/ },

/***/ "./src/repositories/MediaRepository.ts"
/*!*********************************************!*\
  !*** ./src/repositories/MediaRepository.ts ***!
  \*********************************************/
(__unused_webpack_module, exports, __webpack_require__) {

eval("{\nvar __importDefault = (this && this.__importDefault) || function (mod) {\n    return (mod && mod.__esModule) ? mod : { \"default\": mod };\n};\nObject.defineProperty(exports, \"__esModule\", ({ value: true }));\nexports.MediaRepository = void 0;\nconst secret_1 = __importDefault(__webpack_require__(/*! @/config/secret */ \"./src/config/secret.ts\"));\nconst HttpException_1 = __webpack_require__(/*! @/exceptions/HttpException */ \"./src/exceptions/HttpException.ts\");\nconst commonUtils_1 = __webpack_require__(/*! @/utils/commonUtils */ \"./src/utils/commonUtils.ts\");\nconst client_s3_1 = __webpack_require__(/*! @aws-sdk/client-s3 */ \"@aws-sdk/client-s3\");\nconst s3_request_presigner_1 = __webpack_require__(/*! @aws-sdk/s3-request-presigner */ \"@aws-sdk/s3-request-presigner\");\nconst path_1 = __importDefault(__webpack_require__(/*! path */ \"path\"));\nconst uuid_1 = __webpack_require__(/*! uuid */ \"uuid\");\n/* Configure S3 Client for Wasabi */\nconst s3 = new client_s3_1.S3Client({\n    region: secret_1.default.WASABI_BUCKET_REGION,\n    endpoint: secret_1.default.WASABI_ENDPOINT,\n    credentials: {\n        accessKeyId: secret_1.default.WASABI_KEYS,\n        secretAccessKey: secret_1.default.WASABI_SECRETS,\n    },\n});\nclass MediaRepository {\n    static async getUploadSignedUrl(requestData) {\n        try {\n            const subDir = requestData === null || requestData === void 0 ? void 0 : requestData.uuid;\n            const type = requestData === null || requestData === void 0 ? void 0 : requestData.type;\n            const extension = path_1.default.extname(requestData === null || requestData === void 0 ? void 0 : requestData.file_name);\n            const mimeType = (0, commonUtils_1.getContentTypeByFileName)(requestData === null || requestData === void 0 ? void 0 : requestData.file_name);\n            const fileName = type == \"recording\" || type == \"call_screenshot_log\" || type == \"video_recording\" ? `${requestData === null || requestData === void 0 ? void 0 : requestData.file_name}` : `${(0, uuid_1.v4)()}${extension}`;\n            const uploadMime = mimeType.split(\"/\")[0];\n            /** const filePath = type == \"video_recording\" ? `video_recordings/${subDir}/${type}/${fileName}` : `${subDir}/${type}/${fileName}`; **/\n            const filePath = `${subDir}/${type}/${fileName}`;\n            const mediaType = [\n                \"profile\",\n                \"greeting\",\n                \"voicemail\",\n                \"recording\",\n                \"company_logo\",\n                \"resource\",\n                \"sms_media\",\n                \"support\",\n                \"porting_doc\",\n                \"call_screenshot_log\",\n                \"contact\",\n                \"chat\",\n                \"video_recording\",\n                \"prompt\",\n                \"mms\",\n                \"ai\",\n                \"slider_image\",\n                \"fax\",\n                \"reports\", /*MCM_REPORT_MAIL_V1 scheduled report CSVs: random name, read only through default-api's signed-in media route */\n            ];\n            if (mediaType.includes(type) === false) {\n                throw new HttpException_1.HttpException(422, `Invalid type`);\n            }\n            const uploadMimeAr = [\"image\", \"audio\", \"video\", \"text\", \"application\"];\n            const recordingMimeAr = [\"audio\", \"application\"];\n            if (uploadMimeAr.includes(uploadMime) === false) {\n                throw new HttpException_1.HttpException(422, `Invalid file type.`);\n            }\n            if ((type == \"profile\" && uploadMime != \"image\") ||\n                (type == \"company_logo\" && uploadMime != \"image\") ||\n                (type == \"call_screenshot_log\" && uploadMime != \"image\")) {\n                throw new HttpException_1.HttpException(422, `Invalid image type`);\n            }\n            if ((type == \"greeting\" && uploadMime != \"audio\") ||\n                (type == \"voicemail\" && uploadMime != \"audio\")) {\n                throw new HttpException_1.HttpException(422, `Invalid audio type`);\n            }\n            if (type == \"recording\" &&\n                recordingMimeAr.includes(uploadMime) === false) {\n                throw new HttpException_1.HttpException(422, `Invalid audio or zip type`);\n            }\n            if (type === \"ai\" && extension.toLowerCase() !== \".pdf\") {\n                throw new HttpException_1.HttpException(422, `AI files must be PDF`);\n            }\n            try {\n                const command = new client_s3_1.PutObjectCommand({\n                    Bucket: secret_1.default.WASABI_BUCKET,\n                    Key: filePath,\n                });\n                const url = await (0, s3_request_presigner_1.getSignedUrl)(s3, command, { expiresIn: 3600 });\n                const getBucketSize = await this.getBucketSize({\n                    uuid: requestData === null || requestData === void 0 ? void 0 : requestData.uuid,\n                });\n                return { url, file_name: fileName, get_bucket_size: getBucketSize };\n            }\n            catch (error) {\n                console.error(\"🚀 ~ MediaRepository ~ uploadFile ~ error ~ PutObjectCommand:\", error);\n                throw new HttpException_1.HttpException(422, error === null || error === void 0 ? void 0 : error.message);\n            }\n        }\n        catch (error) {\n            console.error(\"🚀 ~ MediaRepository ~ uploadFile ~ error:\", error);\n            throw new HttpException_1.HttpException(422, `${error === null || error === void 0 ? void 0 : error.message}`);\n        }\n    }\n    static async getPresignedUrl(requestData) {\n        try {\n            const { uuid, type, file_name } = requestData;\n            if (uuid == undefined ||\n                uuid == null ||\n                uuid == \"\" ||\n                uuid == \"undefined\") {\n                throw new HttpException_1.HttpException(422, `UUID not found`);\n            }\n            if (type == undefined ||\n                type == null ||\n                type == \"\" ||\n                type == \"undefined\") {\n                throw new HttpException_1.HttpException(422, `Type not found`);\n            }\n            if (file_name == undefined ||\n                file_name == null ||\n                file_name == \"\" ||\n                file_name == \"undefined\") {\n                throw new HttpException_1.HttpException(422, `File name not found`);\n            }\n            /** const filePath: string = type == \"video_recording\" ? `video_recordings/${uuid}/${type}/${file_name}` : `${uuid}/${type}/${file_name}`; **/\n            const filePath = `${uuid}/${type}/${file_name}`;\n            const command = new client_s3_1.GetObjectCommand({\n                Bucket: secret_1.default.WASABI_BUCKET,\n                Key: filePath,\n            });\n            const url = await (0, s3_request_presigner_1.getSignedUrl)(s3, command, { expiresIn: 3600 });\n            return { url };\n        }\n        catch (error) {\n            console.error(\"🚀 ~ MediaRepository ~ getPresignedUrl ~ error:\", error);\n            throw new HttpException_1.HttpException(422, error === null || error === void 0 ? void 0 : error.message);\n        }\n    }\n    static async getDefaultPresignedUrl(requestData) {\n        try {\n            const { type, file_name } = requestData;\n            if (type == undefined ||\n                type == null ||\n                type == \"\" ||\n                type == \"undefined\") {\n                throw new HttpException_1.HttpException(422, `Type not found`);\n            }\n            if (file_name == undefined ||\n                file_name == null ||\n                file_name == \"\" ||\n                file_name == \"undefined\") {\n                throw new HttpException_1.HttpException(422, `File name not found`);\n            }\n            const filePath = `default/${type}/${file_name}`;\n            const command = new client_s3_1.GetObjectCommand({\n                Bucket: secret_1.default.WASABI_BUCKET,\n                Key: filePath,\n            });\n            const url = await (0, s3_request_presigner_1.getSignedUrl)(s3, command, { expiresIn: 3600 });\n            return { url };\n        }\n        catch (error) {\n            console.error(\"🚀 ~ MediaRepository ~ getDefaultPresignedUrl ~ error:\", error);\n            throw new HttpException_1.HttpException(422, error === null || error === void 0 ? void 0 : error.message);\n        }\n    }\n    static async deleteFile(requestedData) {\n        try {\n            const { uuid, type, file_name } = requestedData;\n            const filePath = `${uuid}/${type}/${file_name}`;\n            const command = new client_s3_1.DeleteObjectCommand({\n                Bucket: secret_1.default.WASABI_BUCKET,\n                Key: filePath,\n            });\n            return await s3.send(command);\n        }\n        catch (error) {\n            console.error(\"🚀 ~ MediaRepository ~ deleteFile ~ error:\", error);\n            throw new HttpException_1.HttpException(422, error === null || error === void 0 ? void 0 : error.message);\n        }\n    }\n    static async getBucketSize(requestedData) {\n        try {\n            const { uuid, type } = requestedData;\n            /* prefix to calculate size only for a specific folder */\n            const prefix = uuid && type ? `${uuid}/${type}/` : uuid;\n            let continuationToken = undefined;\n            let totalSize = 0;\n            let totalObjects = 0;\n            do {\n                const command = new client_s3_1.ListObjectsV2Command({\n                    Bucket: secret_1.default.WASABI_BUCKET,\n                    Prefix: prefix,\n                    ContinuationToken: continuationToken,\n                });\n                const response = await s3.send(command);\n                if (response.Contents) {\n                    response.Contents.forEach((obj) => {\n                        var _a;\n                        totalSize += (_a = obj.Size) !== null && _a !== void 0 ? _a : 0;\n                        totalObjects++;\n                    });\n                }\n                continuationToken = response.NextContinuationToken;\n            } while (continuationToken);\n            return {\n                total_objects: totalObjects,\n                total_size_bytes: totalSize,\n                total_size_mb: (totalSize / (1024 * 1024)).toFixed(2),\n                total_size_gb: (totalSize / (1024 * 1024 * 1024)).toFixed(2),\n            };\n        }\n        catch (error) {\n            console.error(\"🚀 ~ MediaRepository ~ getBucketSize ~ error:\", error);\n            throw new HttpException_1.HttpException(422, error === null || error === void 0 ? void 0 : error.message);\n        }\n    }\n}\nexports.MediaRepository = MediaRepository;\n\n\n//# sourceURL=webpack://mycountrymobile-media-api/./src/repositories/MediaRepository.ts?\n}");

/***/ },

/***/ "./src/routes/api.ts"
/*!***************************!*\
  !*** ./src/routes/api.ts ***!
  \***************************/
(__unused_webpack_module, exports, __webpack_require__) {

eval("{\nvar __importDefault = (this && this.__importDefault) || function (mod) {\n    return (mod && mod.__esModule) ? mod : { \"default\": mod };\n};\nObject.defineProperty(exports, \"__esModule\", ({ value: true }));\nexports.ApiRoute = void 0;\nconst express_1 = __webpack_require__(/*! express */ \"express\");\nconst Validator_1 = __importDefault(__webpack_require__(/*! @/middleware/Validator */ \"./src/middleware/Validator.ts\"));\nconst MediaController_1 = __webpack_require__(/*! @/controllers/MediaController */ \"./src/controllers/MediaController.ts\");\nconst Media_1 = __webpack_require__(/*! @/schema/Media */ \"./src/schema/Media.ts\");\nclass ApiRoute {\n    constructor() {\n        this.path = \"/api/v1\";\n        this.router = (0, express_1.Router)();\n        this.media = new MediaController_1.MediaController();\n        this.initializeRoutes();\n    }\n    initializeRoutes() {\n        this.router.get(`/`, this.media.serverVersion);\n        this.router.post(`${this.path}/upload/url`, (0, Validator_1.default)(Media_1.uploadUrl, 'body'), this.media.getUploadSignedUrl);\n        this.router.get(`${this.path}/:uuid/:type/:file_name`, this.media.getMediaFile);\n        this.router.get(`${this.path}/direct/:uuid/:type/:file_name`, this.media.getDirectMediaFile);\n        this.router.get(`${this.path}/default/:type/:file_name`, this.media.getDefaultMediaFile);\n        this.router.delete(`${this.path}/delete`, (0, Validator_1.default)(Media_1.deleteFile, 'body'), this.media.deleteFile);\n        this.router.post(`${this.path}/get-bucket-size`, (0, Validator_1.default)(Media_1.getBucketSize, 'body'), this.media.getBucketSize);\n    }\n}\nexports.ApiRoute = ApiRoute;\n\n\n//# sourceURL=webpack://mycountrymobile-media-api/./src/routes/api.ts?\n}");

/***/ },

/***/ "./src/schema/Media.ts"
/*!*****************************!*\
  !*** ./src/schema/Media.ts ***!
  \*****************************/
(__unused_webpack_module, exports, __webpack_require__) {

eval("{\nvar __importDefault = (this && this.__importDefault) || function (mod) {\n    return (mod && mod.__esModule) ? mod : { \"default\": mod };\n};\nObject.defineProperty(exports, \"__esModule\", ({ value: true }));\nexports.getBucketSize = exports.deleteFile = exports.uploadUrl = void 0;\nconst joi_1 = __importDefault(__webpack_require__(/*! joi */ \"joi\"));\nexports.uploadUrl = joi_1.default.object().options({ abortEarly: false }).keys({\n    uuid: joi_1.default.string().empty().required().trim(true).messages({\n        \"string.base\": \"UUID is required\",\n        \"string.empty\": \"UUID is required\",\n        \"any.required\": \"UUID is required\",\n    }),\n    type: joi_1.default.string().empty().required().valid(\"profile\", \"resource\", \"company_logo\", \"reports\" /*MCM_REPORT_MAIL_V1*/, \"recording\", \"greeting\", \"voicemail\", \"prompt\", \"chat\", \"contact\", \"slider_image\", \"video_recording\", \"mms\", \"ai\", \"fax\").trim(true).messages({\n        \"string.base\": \"Type is required\",\n        \"string.empty\": \"Type is required\",\n        \"any.required\": \"Type is required\",\n        \"any.only\": \"Invalid type.\",\n    }),\n    file_name: joi_1.default.string().empty().required().trim(true).messages({\n        \"string.base\": \"File name is required\",\n        \"string.empty\": \"File name is required\",\n        \"any.required\": \"File name is required\",\n    }),\n});\nexports.deleteFile = joi_1.default.object().options({ abortEarly: false }).keys({\n    uuid: joi_1.default.string().empty().required().trim(true).messages({\n        \"string.base\": \"UUID is required\",\n        \"string.empty\": \"UUID is required\",\n        \"any.required\": \"UUID is required\",\n    }),\n    type: joi_1.default.string().empty().required().valid(\"profile\", \"recording\", \"greeting\", \"voicemail\", \"prompt\", \"chat\", \"contact\", \"slider_image\", \"video_recording\", \"mms\", \"ai\", \"fax\").trim(true).messages({\n        \"string.base\": \"Type is required\",\n        \"string.empty\": \"Type is required\",\n        \"any.required\": \"Type is required\",\n        \"any.only\": \"Invalid type.\",\n    }),\n    file_name: joi_1.default.string().empty().required().trim(true).messages({\n        \"string.base\": \"File name is required\",\n        \"string.empty\": \"File name is required\",\n        \"any.required\": \"File name is required\",\n    }),\n});\nexports.getBucketSize = joi_1.default.object().options({ abortEarly: false }).keys({\n    uuid: joi_1.default.string().empty().required().trim(true).messages({\n        \"string.base\": \"UUID is required\",\n        \"string.empty\": \"UUID is required\",\n        \"any.required\": \"UUID is required\",\n    }),\n    type: joi_1.default.string().optional().valid(\"profile\", \"recording\", \"greeting\", \"voicemail\", \"prompt\", \"chat\", \"contact\", \"slider_image\", \"video_recording\", \"mms\", \"ai\", \"fax\").trim(true).messages({\n        \"string.base\": \"Type must be a string\",\n        \"any.only\": \"Invalid type.\",\n    }),\n});\n\n\n//# sourceURL=webpack://mycountrymobile-media-api/./src/schema/Media.ts?\n}");

/***/ },

/***/ "./src/server.ts"
/*!***********************!*\
  !*** ./src/server.ts ***!
  \***********************/
(__unused_webpack_module, exports, __webpack_require__) {

eval("{\nObject.defineProperty(exports, \"__esModule\", ({ value: true }));\n/* eslint-disable prettier/prettier */\nconst app_1 = __webpack_require__(/*! ./app */ \"./src/app.ts\");\nconst api_1 = __webpack_require__(/*! ./routes/api */ \"./src/routes/api.ts\");\nconst app = new app_1.App([new api_1.ApiRoute()]);\napp.listen();\n\n\n//# sourceURL=webpack://mycountrymobile-media-api/./src/server.ts?\n}");

/***/ },

/***/ "./src/utils/commonUtils.ts"
/*!**********************************!*\
  !*** ./src/utils/commonUtils.ts ***!
  \**********************************/
(__unused_webpack_module, exports, __webpack_require__) {

eval("{\nvar __importDefault = (this && this.__importDefault) || function (mod) {\n    return (mod && mod.__esModule) ? mod : { \"default\": mod };\n};\nObject.defineProperty(exports, \"__esModule\", ({ value: true }));\nexports.base64Decode = exports.base64Encode = exports.sleep = void 0;\nexports.getContentTypeByFileName = getContentTypeByFileName;\nexports.getMimeType = getMimeType;\nconst mime_types_1 = __importDefault(__webpack_require__(/*! mime-types */ \"mime-types\"));\nconst sleep = (ms) => {\n    return new Promise((resolve) => setTimeout(resolve, ms));\n};\nexports.sleep = sleep;\nconst base64Encode = (text) => {\n    return new Promise((resolve) => Buffer.from(text).toString(\"base64\"));\n};\nexports.base64Encode = base64Encode;\nconst base64Decode = (encodedText) => {\n    return new Promise((resolve) => Buffer.from(encodedText, \"base64\").toString(\"utf-8\"));\n};\nexports.base64Decode = base64Decode;\nfunction getContentTypeByFileName(fileName) {\n    const contentType = mime_types_1.default.lookup(fileName);\n    return contentType || 'application/octet-stream';\n}\nfunction getMimeType(ext) {\n    const mimeTypes = {\n        mp4: \"video/mp4\",\n        mp3: \"audio/mpeg\",\n        wav: \"audio/wav\",\n        png: \"image/png\",\n        pdf: \"application/pdf\",\n        txt: \"text/plain\",\n        doc: \"application/msword\",\n        csv: \"text/csv\",\n        json: \"application/json\",\n        msi: \"application/octet-stream\",\n        dmg: \"application/octet-stream\",\n    };\n    return mimeTypes[ext] || \"image/jpeg\";\n}\n\n\n//# sourceURL=webpack://mycountrymobile-media-api/./src/utils/commonUtils.ts?\n}");

/***/ },

/***/ "@aws-sdk/client-s3"
/*!*************************************!*\
  !*** external "@aws-sdk/client-s3" ***!
  \*************************************/
(module) {

module.exports = require("@aws-sdk/client-s3");

/***/ },

/***/ "@aws-sdk/s3-request-presigner"
/*!************************************************!*\
  !*** external "@aws-sdk/s3-request-presigner" ***!
  \************************************************/
(module) {

module.exports = require("@aws-sdk/s3-request-presigner");

/***/ },

/***/ "axios"
/*!************************!*\
  !*** external "axios" ***!
  \************************/
(module) {

module.exports = require("axios");

/***/ },

/***/ "cors"
/*!***********************!*\
  !*** external "cors" ***!
  \***********************/
(module) {

module.exports = require("cors");

/***/ },

/***/ "dotenv"
/*!*************************!*\
  !*** external "dotenv" ***!
  \*************************/
(module) {

module.exports = require("dotenv");

/***/ },

/***/ "express"
/*!**************************!*\
  !*** external "express" ***!
  \**************************/
(module) {

module.exports = require("express");

/***/ },

/***/ "helmet"
/*!*************************!*\
  !*** external "helmet" ***!
  \*************************/
(module) {

module.exports = require("helmet");

/***/ },

/***/ "hpp"
/*!**********************!*\
  !*** external "hpp" ***!
  \**********************/
(module) {

module.exports = require("hpp");

/***/ },

/***/ "joi"
/*!**********************!*\
  !*** external "joi" ***!
  \**********************/
(module) {

module.exports = require("joi");

/***/ },

/***/ "mime-types"
/*!*****************************!*\
  !*** external "mime-types" ***!
  \*****************************/
(module) {

module.exports = require("mime-types");

/***/ },

/***/ "uuid"
/*!***********************!*\
  !*** external "uuid" ***!
  \***********************/
(module) {

module.exports = require("uuid");

/***/ },

/***/ "fs"
/*!*********************!*\
  !*** external "fs" ***!
  \*********************/
(module) {

module.exports = require("fs");

/***/ },

/***/ "path"
/*!***********************!*\
  !*** external "path" ***!
  \***********************/
(module) {

module.exports = require("path");

/***/ }

/******/ 	});
/************************************************************************/
/******/ 	// The module cache
/******/ 	const __webpack_module_cache__ = {};
/******/ 	
/******/ 	// The require function
/******/ 	function __webpack_require__(moduleId) {
/******/ 		// Check if module is in cache
/******/ 		const cachedModule = __webpack_module_cache__[moduleId];
/******/ 		if (cachedModule !== undefined) {
/******/ 			return cachedModule.exports;
/******/ 		}
/******/ 		// Create a new module (and put it into the cache)
/******/ 		const module = __webpack_module_cache__[moduleId] = {
/******/ 			// no module.id needed
/******/ 			// no module.loaded needed
/******/ 			exports: {}
/******/ 		};
/******/ 	
/******/ 		// Execute the module function
/******/ 		if (!(moduleId in __webpack_modules__)) {
/******/ 			delete __webpack_module_cache__[moduleId];
/******/ 			const e = new Error("Cannot find module '" + moduleId + "'");
/******/ 			e.code = 'MODULE_NOT_FOUND';
/******/ 			throw e;
/******/ 		}
/******/ 		__webpack_modules__[moduleId].call(module.exports, module, module.exports, __webpack_require__);
/******/ 	
/******/ 		// Return the exports of the module
/******/ 		return module.exports;
/******/ 	}
/******/ 	
/************************************************************************/
/******/ 	
/******/ 	// startup
/******/ 	// Load entry module and return exports
/******/ 	// This entry module can't be inlined because the eval devtool is used.
/******/ 	let __webpack_exports__ = __webpack_require__("./src/server.ts");
/******/ 	const __webpack_export_target__ = exports;
/******/ 	for(var __webpack_i__ in __webpack_exports__) __webpack_export_target__[__webpack_i__] = __webpack_exports__[__webpack_i__];
/******/ 	if(__webpack_exports__.__esModule) Object.defineProperty(__webpack_export_target__, "__esModule", { value: true });
/******/ 	
/******/ })()
;