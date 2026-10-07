import CommonTable from "@/components/CommonTable";
import { useRef } from "react";

//@ts-nocheck
const UserDetails = ({ pricingDetails }: any) => {
    const tableRef = useRef(null);

    const callColumns = [
        {
            header: "Name",
            accessor: "name",
        },
        {
            header: "Email",
            accessor: "email",
        },
        {
            header: "Join Status",
            accessor: "joinStatus",
        },

        {
            header: "Type",
            accessor: "type",

        },
        {
            header: "Source",
            accessor: "source",
        },
    ];


    return (
        <div className="flex flex-col  gap-5">
            <div className=" flex gap-10 mb-2 items-center">
                <div className="text-lg font-bold">Invitees</div>
            </div>

            <div className="w-full flex justify-center flex-col items-center">
                <CommonTable
                    {...{
                        columns: callColumns,
                        staticData: pricingDetails
                    }}
                    ref={tableRef}
                    isPagination={false}
                />


            </div>
        </div>
    );
};

export default UserDetails;
