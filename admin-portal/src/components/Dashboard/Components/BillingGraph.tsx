//@ts-nocheck

import React from "react";
import CanvasJSReact from "@canvasjs/react-charts";
const CanvasJSChart = CanvasJSReact.CanvasJSChart;

const dataPoints = [
  { label: "Jan", total: 0, did: 0, plan: 0, top_up: 0 },
  { label: "Feb", total: 0, did: 0, plan: 0, top_up: 0 },
  { label: "Mar", total: 0, did: 0, plan: 0, top_up: 0 },
  { label: "Apr", total: 0, did: 0, plan: 0, top_up: 0 },
  { label: "May", total: 0, did: 0, plan: 0, top_up: 0 },
  { label: "Jun", total: 0, did: 0, plan: 0, top_up: 0 },
  { label: "Jul", total: 0, did: 0, plan: 0, top_up: 0 },
  { label: "Aug", total: 0, did: 0, plan: 0, top_up: 0 },
  { label: "Sep", total: 0, did: 0, plan: 0, top_up: 0 },
  { label: "Oct", total: 0, did: 0, plan: 0, top_up: 0 },
  { label: "Nov", total: 0, did: 0, plan: 0, top_up: 0 },
  { label: "Dec", total: 0, did: 0, plan: 0, top_up: 0 },
];

const BillingGraph = ({ graphData, title = "" }) => {
  const options = {
    animationEnabled: true,
    title: {
      text: graphData?.title || title,
      fontSize: 35,
      fontWeight: "semibold",
    },
    toolTip: {
      shared: true,
    },
    axisY: {
      gridColor: "lightgray",
      gridThickness: 1,
      labelFormatter: function (e) {
        return "$" + e?.value;
      },
    },
    data: [
      {
        type: "line",
        name: "Total ",
        showInLegend: true,
        dataPoints: (graphData?.data ?? dataPoints).map((point) => ({
          label: point.label,
          y: parseFloat(point.total),
          yValueFormatString: ",##0",
        })),
      },
      {
        type: "line",
        name: "DID",
        showInLegend: true,
        dataPoints: (graphData?.data ?? dataPoints).map((point) => ({
          label: point.label,
          y: parseFloat(point.did),
          yValueFormatString: "$#,##0",
        })),
        color: "#334feeff",
      },
      {
        type: "line",
        name: "DID Renew",
        showInLegend: true,
        dataPoints: (graphData?.data ?? dataPoints).map((point) => ({
          label: point.label,
          y: parseFloat(point.did_renew ?? 0),
          yValueFormatString: "$#,##0",
        })),
        color: "#a8c4e9ff",
      },
      {
        type: "line",
        name: "Plan Renew",
        showInLegend: true,
        dataPoints: (graphData?.data ?? dataPoints).map((point) => ({
          label: point.label,
          y: parseFloat(point.plan_renew ?? 0),
          yValueFormatString: "$#,##0",
        })),
        color: "green",
      },
      {
        type: "line",
        name: "Plan Purchased",
        showInLegend: true,
        dataPoints: (graphData?.data ?? dataPoints).map((point) => ({
          label: point.label,
          y: parseFloat(point.plan_purchase ?? 0),
          yValueFormatString: "$#,##0",
        })),
        color: "#7cec50ff",
      },
      {
        type: "line",
        name: "Top Up",
        showInLegend: true,
        dataPoints: (graphData?.data ?? dataPoints).map((point) => ({
          label: point.label,
          y: parseFloat(point.topup ?? 0),
          yValueFormatString: "$#,##0",
        })),
        color: "#D71313",
      },
      {
        type: "line",
        name: "Storage Purchase",
        showInLegend: true,
        dataPoints: (graphData?.data ?? dataPoints).map((point) => ({
          label: point.label,
          y: parseFloat(point.storage_purchase ?? 0),
          yValueFormatString: "$#,##0",
        })),
        color: "#D2B48C",
      },

    ],
  };

  return <CanvasJSChart options={options} />;
};

export default BillingGraph;
