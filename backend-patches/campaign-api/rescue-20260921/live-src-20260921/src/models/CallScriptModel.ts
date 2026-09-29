{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.CallScriptSchema = void 0;
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
exports.CallScriptSchema = new mongoose_1.Schema({
    company_uuid: {
        type: String,
        required: false,
    },
    siteId: {
        type: String,
        default: null,
    },
    client_uuid: {
        type: String,
        default: null,
    },
    createdById: {
        type: String,
        required: false,
    },
    createdByName: {
        type: String,
        default: null,
    },
    updatedById: {
        type: String,
        default: null,
    },
    updatedByName: {
        type: String,
        default: null,
    },
    name: {
        type: String,
        default: null,
    },
    script: {
        type: Object,
        default: null,
    },
    dialMethod: {
        type: String,
        enum: ['PREDICTIVE', 'PROGRESSIVE', 'PREVIEW', 'QUEUE', 'CLIENT'],
        default: 'PREVIEW',
    },
    /* A template is a starting point, not a script a call can use: it is
       offered when a new script is created and never attached to a
       campaign or a queue. Saved from any script with "save as template". */
    isTemplate: {
        type: Boolean,
        default: false,
    },
    description: {
        type: String,
        default: "",
        trim: true,
        maxlength: 200,
    },
    /* A draft is being written: it is not offered to a campaign or a
       queue and is not served to an agent. Rows saved before this field
       existed have no status and count as published. Editing a published
       script keeps it published; there is no versioning. */
    status: {
        type: String,
        enum: ['draft', 'published'],
        default: 'published',
    },
    /* The script as pages (helpers/CallScriptPages.ts). `script` above
       keeps page one, so anything that still reads one body sees the
       opening page. An empty list means the script is `script` alone. */
    pages: {
        type: [Object],
        default: [],
    },
}, {
    timestamps: true,
});
exports.CallScriptSchema.index({ company_uuid: 1 });
exports.CallScriptSchema.index({ name: 1 });
exports.CallScriptSchema.index({ company_uuid: 1, isTemplate: 1 });
exports.CallScriptSchema.index({ company_uuid: 1, status: 1 });


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/models/CallScriptModel.ts?
}