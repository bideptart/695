//@ts-nocheck
import React, { forwardRef, useImperativeHandle, useRef } from "react";
import Cropper from "react-cropper";
import "cropperjs/dist/cropper.css";

const FileCropper = forwardRef(({ image = null }, ref) => {
  const cropperRef = useRef(null);
  const getCropData = (e) => {
    if (typeof cropperRef?.current?.cropper !== "undefined") {
      return cropperRef.current?.cropper.getCroppedCanvas().toDataURL();
    }
  };

  useImperativeHandle(ref, () => {
    return { getCropData };
  }, []);

  return (
    <div>
      <Cropper
        ref={cropperRef}
        className="cropperBox"
        style={{ height: "100%", width: "100%", textAlign: "center" }}
        // zoomTo={1}
        // zoomTo={0.5}
        initialAspectRatio={1}
        preview=".img-preview"
        src={image}
        viewMode={1}
        minCropBoxHeight={200}
        minCropBoxWidth={200}
        background={false}
        responsive={true}
        autoCropArea={1}
        checkOrientation={false}
        guides={true}
      />
    </div>
  );
});

export default FileCropper;
