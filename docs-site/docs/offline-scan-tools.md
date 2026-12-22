# Offline page tools

## Automatic book scanning

Enable cropping and **Automatic book splitting** under **Document detection**. This is off by default. Landscape camera scans and imported photos with a detected fold produce two editable pages. **Right page first** defaults to on for Persian books. Turn it off for English books. If detection fails, the ordinary crop remains. Enable the crop prompt to review or restore it before saving. CardWallet and OCR-only camera captures bypass automatic splitting.

## Persian and English together

Choose **Persian + English** in OCR settings or the OCR start sheet. This replaces the current selection with `fas+eng`. Use Download or confirm missing models when starting recognition. Both models must be available for the selected quality. After download recognition is local. Reopen the language picker to change the selection.

## Split a book spread

In Document Scanner, open the crop preview for a camera capture or imported photo and tap **Split book**. Choose right page first for Persian books or left page first for English books. Review the two outlines before confirming. The detector looks for a continuous dark fold near the center, including tilted folds. If uncertain it starts at the midpoint. Adjust the corners manually to exclude the table or background. Tap **Split book** again to change reading order or restore the previous crop. Changing layouts clears the crop undo history. Quick camera OCR processes one crop, so use the document capture flow to recognize both pages. If the camera skips the preview, enable the option to always prompt for cropping.

## Saved page filters

Keep the original image. Open a saved page in the editor and expand the image processing sheet. Under Transformations, enable one tool at a time and check the full page. Disable a tool to render again from the original. These controls are deliberately excluded from camera defaults. The order of switches matters. Remove fingers and flatten the page before lightening the binding, correcting shadows and cleaning paper.

| Control | What to expect |
| --- | --- |
| Flatten book | Fits curved text baselines. Needs at least three long, consistent horizontal bands per page. With five or more bands the curvature can vary from top to bottom. For landscape spreads, a detected gutter separates the fits. It does not split the document. |
| Detect spine | Locates a dark near-central straight or tilted gutter and brightens it. May also detect a long vertical graphic. |
| Reduce shadows | Estimates local paper brightness and lifts uneven lighting. |
| Clean paper | Whitens near-neutral pixels close to the local paper tone. Check faint pencil marks before sharing. |
| Detect tables | Strengthens ruled grids with four or more intersections. Does not infer borderless tables or export cells. |
| Remove fingers | Repairs skin-colored patches touching the margins. It can affect colored art and cannot recover hidden text. |
| Adaptive detail | Samples the original crop with cubic interpolation, then sharpens local edges. Doubles each side for crops up to 2 million pixels with neither side above 6000 pixels. Larger crops keep their dimensions. No trained model is used. |

Native filters skip images over 16 million pixels, sides below 32 pixels or sides of 32767 pixels and above. Changing flattening, finger removal or adaptive detail clears stale OCR. Run recognition again before exporting searchable text. Keep an unmodified copy of important documents. All processing is local.

## Implementation references

The C++ implementation is original. Algorithm references include [Leptonica text line fitting](https://github.com/DanBloomberg/leptonica/blob/master/src/dewarp2.c), [Leptonica background estimation](https://github.com/DanBloomberg/leptonica/blob/master/src/adaptmap.c) and [OpenCV directional morphology](https://github.com/opencv/opencv/blob/4.x/samples/cpp/tutorial_code/ImgProc/morph_lines_detection/Morphology_3.cpp). Margin repair uses OpenCV Telea inpainting. No model files or new runtime libraries are required.

## Verification

The Android app uses NDK 29.0.14206865 for the OpenMP symbols required by the prebuilt OpenCV Mobile 4.13 libraries. The minimum Android API remains 24.

Run CMake on cpp/tests with OpenCV core, imgproc, imgcodecs and photo installed. Use a Debug build for assertions and run ctest --output-on-failure in the build directory. For device checks, save and reopen a page, toggle each control, compare the dimensions of a 1000 by 1200 crop before and after adaptive detail, check a large crop, then run OCR again. Check both opaque and transparent PNG imports.
