//@ts-nocheck

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const Tooltip = ({
  text,
  children,
  tooltipPosition = "bottom", // Default to right
  extraClasses = "",
}) => {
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

    // Calculate position based on tooltipPosition prop
    switch (tooltipPosition) {
      case "right":
        top = childRect.top;
        left = childRect.left + 30;
        break;
      case "left":
        top = childRect.top;
        left = childRect.left - tooltipRect.width - 10;
        break;
      case "top":
        top = childRect.top - tooltipRect.height - 10;
        left = childRect.left + (childRect.width - tooltipRect.width) / 2;
        break;
      case "bottom":
        top = childRect.bottom + 10;
        left = childRect.left + (childRect.width - tooltipRect.width) / 2;
        break;
      default: // right
        top = childRect.top;
        left = childRect.left + 30;
    }

    // Viewport boundary checks
    if (left + tooltipRect.width > viewportWidth) {
      left = viewportWidth - tooltipRect.width - 10;
    }

    if (left < 0) {
      left = 10;
    }

    if (top + tooltipRect.height > viewportHeight) {
      top = viewportHeight - tooltipRect.height - 10;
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
  }, [visible, tooltipPosition]); // Add tooltipPosition to dependencies

  const handleMouseEnter = () => setVisible(true);
  const handleMouseLeave = () => setVisible(false);

  const renderTooltip = () => {
    if (!visible) return null;

    return createPortal(
      <span
        ref={tooltipRef}
        className={`tooltip z-50 rounded shadow-lg py-1 px-2 text-xs w-max flex flex-wrap max-w-60 bg-grey-800 text-white ${extraClasses}`}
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