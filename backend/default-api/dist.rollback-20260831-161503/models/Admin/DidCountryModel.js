"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DidCountryPackageCostModel = void 0;
const sequelize_1 = require("sequelize");
const database_1 = require("../../config/database");
var PackageType;
(function (PackageType) {
    PackageType["LOCAL_DID"] = "LOCAL_DID";
    PackageType["MOBILE_DID"] = "MOBILE_DID";
    PackageType["TOLLFREE_DID"] = "TOLLFREE_DID";
})(PackageType || (PackageType = {}));
const defaultPackagesCost = [
    { type: PackageType.LOCAL_DID, cost: 0.00 },
    { type: PackageType.MOBILE_DID, cost: 0.00 },
    { type: PackageType.TOLLFREE_DID, cost: 0.00 },
];
const defaultLocalDetails = {
    isAvailable: false,
    cost: 0.0,
    docRequired: false,
    setupFee: 0.0,
    regulatoryAction: null,
    regulatory_requirements: [],
};
const defaultTollFreeDetails = {
    isAvailable: false,
    cost: 0.0,
    docRequired: true,
    setupFee: 0.0,
    regulatoryAction: null,
    regulatory_requirements: [],
};
class DidCountryPackageCostModel extends sequelize_1.Model {
}
exports.DidCountryPackageCostModel = DidCountryPackageCostModel;
DidCountryPackageCostModel.init({
    uuid: {
        type: sequelize_1.DataTypes.UUID,
        defaultValue: sequelize_1.DataTypes.UUIDV4,
        allowNull: false,
        primaryKey: true,
    },
    country_code_iso3: {
        type: sequelize_1.DataTypes.STRING(30),
        allowNull: true,
    },
    country_code_iso2: {
        type: sequelize_1.DataTypes.STRING(30),
        allowNull: true,
    },
    country_name: {
        type: sequelize_1.DataTypes.STRING(30),
        allowNull: true,
    },
    dial_code: {
        type: sequelize_1.DataTypes.STRING(5),
        allowNull: true,
    },
    packages_cost: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
        defaultValue: defaultPackagesCost
    },
    local: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: false,
        defaultValue: defaultLocalDetails,
    },
    toll_free: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: false,
        defaultValue: defaultTollFreeDetails,
    },
    is_top_country: {
        type: sequelize_1.DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
    },
    display_order: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
    },
    // needs_registration: {
    //     type: DataTypes.SMALLINT,
    //     allowNull: false,
    //     defaultValue: 0,
    // },
    region: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
        defaultValue: null,
    },
    status: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 1,
    },
    created_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
    updated_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
}, {
    sequelize: database_1.sequelize,
    tableName: "did_countries_package_cost",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
});
exports.default = DidCountryPackageCostModel;
