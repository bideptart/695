const CustomTooltip = ({
  text,
  children,
  side,
}: {
  text: string | React.ReactNode;
  children: React.ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
}) => {
  const title = typeof text === 'string' ? text : undefined;
  return (
    <span title={title} data-side={side} className="inline-flex">
      {children}
    </span>
  );
};

export default CustomTooltip;
