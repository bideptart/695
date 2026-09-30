//@ts-nocheck

import React from 'react';
import CanvasJSReact from '@canvasjs/react-charts';
const CanvasJSChart = CanvasJSReact.CanvasJSChart;

const dataPoints = [
  { label: 'Jan', total: 0, new: 0, inactive: 0 },
  { label: 'Feb', total: 0, new: 0, inactive: 0 },
  { label: 'Mar', total: 0, new: 0, inactive: 0 },
  { label: 'Apr', total: 0, new: 0, inactive: 0 },
  { label: 'May', total: 0, new: 0, inactive: 0 },
  { label: 'Jun', total: 0, new: 0, inactive: 0 },
  { label: 'Jul', total: 0, new: 0, inactive: 0 },
  { label: 'Aug', total: 0, new: 0, inactive: 0 },
  { label: 'Sep', total: 0, new: 0, inactive: 0 },
  { label: 'Oct', total: 0, new: 0, inactive: 0 },
  { label: 'Nov', total: 0, new: 0, inactive: 0 },
  { label: 'Dec', total: 0, new: 0, inactive: 0 },
];

const MemberGraph = ({ graphData }) => {
  const options = {
    animationEnabled: true,
    title: {
      text: graphData?.title ?? 'Yearly Members Summary',
      fontSize: 35,
      fontWeight: 'semibold',
    },
    toolTip: {
      shared: true,
    },
    axisY: {
      gridColor: 'lightgray',
      gridThickness: 1,
    },
    data: [
      {
        type: 'column',
        name: 'Total Members',
        showInLegend: true,
        dataPoints: (graphData?.data ?? dataPoints).map((point) => ({ label: point.label, y: point.total })),
        color: '#D8D9DA',
      },
      {
        type: 'line',
        name: 'New Members',
        showInLegend: true,
        dataPoints: (graphData?.data ?? dataPoints).map((point) => ({ label: point.label, y: point.new })),
        color: '#0E8222',
      },
      {
        type: 'line',
        name: 'Inactive Members',
        showInLegend: true,
        dataPoints: (graphData?.data ?? dataPoints).map((point) => ({ label: point.label, y: point.inactive })),
        color: '#EC53B0',
      },
    ],
  };

  return <CanvasJSChart options={options} />;
};

export default MemberGraph;