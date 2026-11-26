import 'react'

declare module 'react' {
  interface CSSProperties {
    [key: `--${string}`]: string | number | undefined
    ':hover'?: React.CSSProperties
    ':active'?: React.CSSProperties
    ':focus'?: React.CSSProperties
    ':disabled'?: React.CSSProperties
    ':before'?: React.CSSProperties
    ':after'?: React.CSSProperties
    ':first-child'?: React.CSSProperties
    ':last-child'?: React.CSSProperties
    ':nth-child'?: React.CSSProperties
  }
}
