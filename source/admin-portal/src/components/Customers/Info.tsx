//@ts-nocheck
import { useQuery } from '@tanstack/react-query';
import React from 'react';
import { customerInfo } from './action';
import FullPageLoader from '../FullPageLoader';

const Info = ({ initialData }) => {
    const { data, isLoading } = useQuery({
        queryKey: ["customerInfo", initialData?.uuid],
        queryFn: () => customerInfo(initialData?.uuid),
        enabled: !!initialData?.uuid
    });

    const notifications = data?.notification_settings?.notification_settings || {};

    return (
        <div className="h-screen overflow-y-auto p-6 bg-white shadow rounded-md">
            {isLoading && <FullPageLoader />}

            <h2 className="text-2xl font-semibold mb-4">User Information</h2>
            <div className="space-y-2">
                <p><span className="font-medium">Name:</span> {data?.first_name} {data?.last_name}</p>
                <p><span className="font-medium">Email:</span> {data?.email}</p>
                <p><span className="font-medium">Phone:</span> {data?.phone}</p>
                <p><span className="font-medium">Role:</span> {data?.role}</p>
                <p><span className="font-medium">Status:</span> {data?.status}</p>
                <p><span className="font-medium">SIP Status:</span> {data?.sip_status}</p>
            </div>

            <h3 className="text-xl font-semibold mt-6 mb-2">Notification Settings</h3>
            <div className="space-y-4">
                {Object.entries(notifications).map(([type, methods]) => (
                    <div key={type} className="bg-gray-100 p-4 rounded-md">
                        <p className="font-medium text-gray-700 uppercase mb-2">{type.replace('_', ' ')}</p>
                        <ul className="list-disc list-inside space-y-1">
                            {Object.entries(methods).map(([method, enabled]) => (
                                <li key={method} className="text-sm text-gray-800">
                                    {method}: {enabled ? '✅' : '❌'}
                                </li>
                            ))}
                        </ul>
                    </div>
                ))}
            </div>
        </div>
    );
};

export default Info;
