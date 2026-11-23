declare module 'mammoth/mammoth.browser.js' {
  export interface MammothResult {
    value: string
    messages: unknown[]
  }
  export function convertToHtml(input: { arrayBuffer: ArrayBuffer }): Promise<MammothResult>
  const mammoth: { convertToHtml: typeof convertToHtml }
  export default mammoth
}

declare module 'docx-preview' {
  export interface DocxRenderOptions {
    className?: string
    inWrapper?: boolean
    ignoreWidth?: boolean
    ignoreHeight?: boolean
    ignoreFonts?: boolean
    breakPages?: boolean
    ignoreLastRenderedPageBreak?: boolean
    experimental?: boolean
    useBase64URL?: boolean
    renderHeaders?: boolean
    renderFooters?: boolean
    renderFootnotes?: boolean
    renderEndnotes?: boolean
  }
  export function renderAsync(
    data: Blob | ArrayBuffer,
    bodyContainer: HTMLElement,
    styleContainer?: HTMLElement,
    options?: DocxRenderOptions
  ): Promise<unknown>
}
