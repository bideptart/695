//@ts-nocheck
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const Tooltip = ({ text, children, extraClasses = "" }) => {
  const [visible, setVisible] = useState(false);
  const tooltipRef = useRef(null);
  const childRef = useRef(null);

  const calculatePosition = () => {
    const childRect = childRef.current.getBoundingClientRect();
    const tooltipRect = tooltipRef.current?.getBoundingClientRect();

    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    let top = 0;
    let left = 0;

    top = childRect.top;
    left = childRect.left + 30;

    if (left + tooltipRect.width > viewportWidth) {
      left = viewportWidth - tooltipRect.width - 50;
    }

    if (left < 0) {
      left = 10;
    }

    if (top + tooltipRect.height > viewportHeight) {
      top = childRect.top - tooltipRect.height;
    }

    if (top < 0) {
      top = 10;
    }

    return { top, left };
  };

  useEffect(() => {
    if (visible) {
      const position = calculatePosition();
      if (tooltipRef.current) {
        tooltipRef.current.style.top = `${position.top}px`;
        tooltipRef.current.style.left = `${position.left}px`;
      }
    }
  }, [visible]);

  const handleMouseEnter = () => setVisible(true);
  const handleMouseLeave = () => setVisible(false);

  const renderTooltip = () => {
    if (!visible) return null;

    return createPortal(
      <span
        ref={tooltipRef}
        className={`tooltip  z-50 rounded shadow-lg py-1 px-2 text-xs w-max flex flex-wrap max-w-60 bg-grey-800 text-white ${extraClasses}`}
        style={{ position: "absolute" }}
      >
        {text}
      </span>,
      document.body
    );
  };

  return (
    <a
      href="#"
      className="has-tooltip relative"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      ref={childRef}
    >
      {children}
      {renderTooltip()}
    </a>
  );
};

export default Tooltip;
