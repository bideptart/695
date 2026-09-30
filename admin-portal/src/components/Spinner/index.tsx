const Spinner = ({size=8,border="4"}:any) => {
  return (
    <div className="flex items-center justify-center">
      <div className={`spinner-border w-${size} h-${size} border-4`}></div>
    </div>
  );
};

export default Spinner;
