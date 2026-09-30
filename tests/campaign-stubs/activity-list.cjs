/* Stand-in for @/components/activity-list/activity-list: draws the payload it
   was handed, so a test can read what the real list would have sent. */
const React = require('react');

const ActivityList = (props) =>
  React.createElement('div', {
    'data-testid': 'activity-list',
    'data-type': props.activityType,
    'data-payload': JSON.stringify(props.payloadExtraParams || null),
  });

module.exports = ActivityList;
module.exports.default = ActivityList;
