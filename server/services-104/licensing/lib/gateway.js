"use strict";
/* Picks the card gateway driver. Only 'simulated' ships in this kit; a real
   driver is dropped in as gateway.<name>.js exporting create<Name>Gateway and
   selected with LICENSING_GATEWAY=<name>. An unknown name fails closed: no
   gateway, no charge. */

let shared = null;

function getGateway(name = process.env.LICENSING_GATEWAY || "simulated") {
  if (shared && shared.name === name) return shared;
  if (name === "simulated") {
    shared = require("./gateway.simulated").createSimulatedGateway();
    return shared;
  }
  let mod;
  try {
    mod = require(`./gateway.${name}`);
  } catch (e) {
    throw new Error(`Licensing gateway '${name}' is not installed (dist/helpers/licensing/gateway.${name}.js). No charge was made.`);
  }
  const factory = Object.keys(mod).map((k) => mod[k]).find((v) => typeof v === "function");
  if (!factory) throw new Error(`gateway.${name}.js exports no factory`);
  shared = factory();
  return shared;
}

module.exports = { getGateway };
