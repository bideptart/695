import moment from "moment";

//@ts-nocheck
const ChatDetails = ({ data }: any) => {
  console.log(data, "data")


  return (
    <div className="flex flex-col  gap-5">

      {data?.requests?.reverse()?.map((item: any) => {
        return (
          <div className="w-full flex justify-center flex-col items-center">
            <div className="w-full">
              <p className="rounded-2xl bg-sky-500 w-fit px-2.5 py-1 m-1 text-white">
                {item?.message || "No message found"}
                <span className="font-light text-[10px] m-[10px]"  >{item?.created_at ? moment(item?.created_at).format("LLL") : null}</span>
              </p>
            </div>
            <div className="w-full flex flex-col items-end">
              {item?.reply?.length ? (
                item?.reply?.reverse()?.map((reply: any, index: number) => {
                  return (
                    <p key={index} className="rounded-2xl bg-grey-500 w-fit px-2.5 py-1 m-1 text-white">
                      {reply?.reply || "-"}
                      <span className="font-light text-[10px] m-[10px]"  >{reply?.created_at ? moment(reply?.created_at).format("LLL") : null}</span>
                    </p>
                  )
                })
              ) : null}
            </div>
          </div>
        )
      })}


    </div>
  );
};

export default ChatDetails;
