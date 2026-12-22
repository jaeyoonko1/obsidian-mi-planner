# PPTX Studio

MIT · 원본 커밋 `5bb16e49`

아래의 원문 고지와 파일 목록을 배포 시 함께 제공한다.

~~~text
MIT License

Copyright (c) 2026 yut0takagi

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

~~~

## 이식한 파일

| PPTX Studio | MI-Planner |
|---|---|
| `src/edit/animationCommands.ts` | `plugin/src/office/edit/animationCommands.ts` |
| `src/edit/CaretPainter.ts` | `plugin/src/office/edit/CaretPainter.ts` |
| `src/edit/clipboardImage.ts` | `plugin/src/office/edit/clipboardImage.ts` |
| `src/edit/commands.ts` | `plugin/src/office/edit/commands.ts` |
| `src/edit/CropController.ts` | `plugin/src/office/edit/CropController.ts` |
| `src/edit/DeckEditor.ts` | `plugin/src/office/edit/DeckEditor.ts` |
| `src/edit/dragMath.ts` | `plugin/src/office/edit/dragMath.ts` |
| `src/edit/EditController.ts` | `plugin/src/office/edit/EditController.ts` |
| `src/edit/findReplace.ts` | `plugin/src/office/edit/findReplace.ts` |
| `src/edit/formatCommands.ts` | `plugin/src/office/edit/formatCommands.ts` |
| `src/edit/geometryWrite.ts` | `plugin/src/office/edit/geometryWrite.ts` |
| `src/edit/GuideController.ts` | `plugin/src/office/edit/GuideController.ts` |
| `src/edit/History.ts` | `plugin/src/office/edit/History.ts` |
| `src/edit/insertCommands.ts` | `plugin/src/office/edit/insertCommands.ts` |
| `src/edit/liveFrame.ts` | `plugin/src/office/edit/liveFrame.ts` |
| `src/edit/Selection.ts` | `plugin/src/office/edit/Selection.ts` |
| `src/edit/SelectionOverlay.ts` | `plugin/src/office/edit/SelectionOverlay.ts` |
| `src/edit/ShapeEditor.ts` | `plugin/src/office/edit/ShapeEditor.ts` |
| `src/edit/slideCommands.ts` | `plugin/src/office/edit/slideCommands.ts` |
| `src/edit/tableCommands.ts` | `plugin/src/office/edit/tableCommands.ts` |
| `src/edit/textEdit.ts` | `plugin/src/office/edit/textEdit.ts` |
| `src/edit/textSelection.ts` | `plugin/src/office/edit/textSelection.ts` |
| `src/export/deckPdf.ts` | `plugin/src/office/export/deckPdf.ts` |
| `src/export/pdf.ts` | `plugin/src/office/export/pdf.ts` |
| `src/export/png.ts` | `plugin/src/office/export/png.ts` |
| `src/i18n.ts` | `plugin/src/office/i18n.ts` |
| `src/ooxml/animation.ts` | `plugin/src/office/ooxml/animation.ts` |
| `src/ooxml/contentTypes.ts` | `plugin/src/office/ooxml/contentTypes.ts` |
| `src/ooxml/format.ts` | `plugin/src/office/ooxml/format.ts` |
| `src/ooxml/guides.ts` | `plugin/src/office/ooxml/guides.ts` |
| `src/ooxml/insert.ts` | `plugin/src/office/ooxml/insert.ts` |
| `src/ooxml/rels.ts` | `plugin/src/office/ooxml/rels.ts` |
| `src/ooxml/slideOps.ts` | `plugin/src/office/ooxml/slideOps.ts` |
| `src/ooxml/table.ts` | `plugin/src/office/ooxml/table.ts` |
| `src/ooxml/tree.ts` | `plugin/src/office/ooxml/tree.ts` |
| `src/pptx/chart.ts` | `plugin/src/office/pptx/chart.ts` |
| `src/pptx/color.ts` | `plugin/src/office/pptx/color.ts` |
| `src/pptx/geometry.ts` | `plugin/src/office/pptx/geometry.ts` |
| `src/pptx/lookup.ts` | `plugin/src/office/pptx/lookup.ts` |
| `src/pptx/package.ts` | `plugin/src/office/pptx/package.ts` |
| `src/pptx/parse.ts` | `plugin/src/office/pptx/parse.ts` |
| `src/pptx/shapes.ts` | `plugin/src/office/pptx/shapes.ts` |
| `src/pptx/style.ts` | `plugin/src/office/pptx/style.ts` |
| `src/pptx/text.ts` | `plugin/src/office/pptx/text.ts` |
| `src/pptx/transition.ts` | `plugin/src/office/pptx/transition.ts` |
| `src/pptx/types.ts` | `plugin/src/office/pptx/types.ts` |
| `src/pptx/xml.ts` | `plugin/src/office/pptx/xml.ts` |
| `src/render/DeckViewer.ts` | `plugin/src/office/render/DeckViewer.ts` |
| `src/render/links.ts` | `plugin/src/office/render/links.ts` |
| `src/render/Presenter.ts` | `plugin/src/office/render/Presenter.ts` |
| `src/render/renderChart.ts` | `plugin/src/office/render/renderChart.ts` |
| `src/render/renderSlide.ts` | `plugin/src/office/render/renderSlide.ts` |
| `src/render/slideshow.ts` | `plugin/src/office/render/slideshow.ts` |
| `src/settings.ts` | `plugin/src/office/settings.ts` |
| `src/ui/animationTab.ts` | `plugin/src/office/ui/animationTab.ts` |
| `src/ui/ContextToolbar.ts` | `plugin/src/office/ui/ContextToolbar.ts` |
| `src/ui/InspectorPane.ts` | `plugin/src/office/ui/InspectorPane.ts` |
| `src/ui/modals.ts` | `plugin/src/office/ui/modals.ts` |
| `src/ui/paneHeader.ts` | `plugin/src/office/ui/paneHeader.ts` |
| `src/ui/PaneSplitter.ts` | `plugin/src/office/ui/PaneSplitter.ts` |
| `src/ui/Ribbon.ts` | `plugin/src/office/ui/Ribbon.ts` |
| `src/ui/SelectionPane.ts` | `plugin/src/office/ui/SelectionPane.ts` |
| `src/ui/tabs.ts` | `plugin/src/office/ui/tabs.ts` |
| `src/view/PptxView.ts` | `plugin/src/office/view/PptxView.ts` |
| `src/view/slideRef.ts` | `plugin/src/office/view/slideRef.ts` |
| `tests/unit/animation.test.ts` | `plugin/test/office/animation.test.ts` |
| `tests/unit/bullet.test.ts` | `plugin/test/office/bullet.test.ts` |
| `tests/unit/chartLimits.test.ts` | `plugin/test/office/chartLimits.test.ts` |
| `tests/unit/clipboardImage.test.ts` | `plugin/test/office/clipboardImage.test.ts` |
| `tests/unit/color.test.ts` | `plugin/test/office/color.test.ts` |
| `tests/unit/comboChart.test.ts` | `plugin/test/office/comboChart.test.ts` |
| `tests/unit/dragMath.test.ts` | `plugin/test/office/dragMath.test.ts` |
| `tests/unit/duplicateSlide.test.ts` | `plugin/test/office/duplicateSlide.test.ts` |
| `tests/unit/emptyTextBody.test.ts` | `plugin/test/office/emptyTextBody.test.ts` |
| `tests/unit/findReplace.test.ts` | `plugin/test/office/findReplace.test.ts` |
| `tests/unit/geometry.test.ts` | `plugin/test/office/geometry.test.ts` |
| `tests/unit/miniDeck.ts` | `plugin/test/office/miniDeck.ts` |
| `tests/unit/pdf.test.ts` | `plugin/test/office/pdf.test.ts` |
| `tests/unit/presentButton.test.ts` | `plugin/test/office/presentButton.test.ts` |
| `tests/unit/selectionOverlay.test.ts` | `plugin/test/office/selectionOverlay.test.ts` |
| `tests/unit/slideModel.test.ts` | `plugin/test/office/slideModel.test.ts` |
| `tests/unit/slideRef.test.ts` | `plugin/test/office/slideRef.test.ts` |
| `tests/unit/slideshow.test.ts` | `plugin/test/office/slideshow.test.ts` |
| `tests/unit/transition.test.ts` | `plugin/test/office/transition.test.ts` |
| `tests/unit/xml.test.ts` | `plugin/test/office/xml.test.ts` |
| `tests/unit/hiddenSlides.test.ts` | `plugin/test/office/hiddenSlides.test.ts` |
| `tests/unit/hyperlinks.test.ts` | `plugin/test/office/hyperlinks.test.ts` |
| `tests/unit/lookupKeys.test.ts` | `plugin/test/office/lookupKeys.test.ts` |
| `tests/unit/presenter.test.ts` | `plugin/test/office/presenter.test.ts` |
| `scripts/dom-shim.ts` | `plugin/test/office/dom.ts` |
| `styles.css` | `plugin/styles/office.css` |
