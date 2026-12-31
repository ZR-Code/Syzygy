export function Box({ as: Tag = 'div', className, ...rest }) {
  return <Tag className={`box ${className ?? ''}`} {...rest} />;
}
