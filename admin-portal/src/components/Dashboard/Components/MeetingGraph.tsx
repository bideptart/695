//@ts-nocheck

import React from 'react';
import CanvasJSReact from '@canvasjs/react-charts';

const CanvasJSChart = CanvasJSReact.CanvasJSChart;

const dataPoints = [
    { label: 'Jan', total: 0, instants: 0, scheduled: 0 },
    { label: 'Feb', total: 0, instants: 0, scheduled: 0 },
    { label: 'Mar', total: 0, instants: 0, scheduled: 0 },
    { label: 'Apr', total: 0, instants: 0, scheduled: 0 },
    { label: 'May', total: 0, instants: 0, scheduled: 0 },
    { label: 'Jun', total: 0, instants: 0, scheduled: 0 },
    { label: 'Jul', total: 0, instants: 0, scheduled: 0 },
    { label: 'Aug', total: 0, instants: 0, scheduled: 0 },
    { label: 'Sep', total: 0, instants: 0, scheduled: 0 },
    { label: 'Oct', total: 0, instants: 0, scheduled: 0 },
    { label: 'Nov', total: 0, instants: 0, scheduled: 0 },
    { label: 'Dec', total: 0, instants: 0, scheduled: 0 },
];

const MeetingGraph = ({ graphData }) => {
    const options = {
        animationEnabled: true,
        title: {
            text: graphData?.title ?? 'Yearly Meeting Summary ',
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
                name: 'Total Meetings',
                showInLegend: true,
                dataPoints: (graphData?.data ?? dataPoints).map((point) => ({ label: point.label, y: point.total })),
                color: '#D8D9DA',
            },
            {
                type: 'line',
                name: 'Instants',
                showInLegend: true,
                dataPoints: (graphData?.data ?? dataPoints).map((point) => ({ label: point.label, y: point.instants })),
                color: '#EC53B0',
            },
            {
                type: 'area',
                name: 'Scheduled',
                showInLegend: true,
                dataPoints: (graphData?.data ?? dataPoints).map((point) => ({ label: point.label, y: point.scheduled })),
                color: '#96C291',
            },
        ],
    };

    return <CanvasJSChart options={options} />;
};

export default MeetingGraph;
