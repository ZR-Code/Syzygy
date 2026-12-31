// Components of packages that hand everything they get on to one HTML element, also when they have no class name yet.
// Those of the packages with a version behind them were measured in Chromium, with that version: each one was drawn with a class name and an
// attribute it doesn't know, and both had to end up on the same element. Left out: what appears by itself or somewhere else on the page (dialogs,
// menus, messages), and fields, where that depends on the other props.
import type { File } from '@babel/types';
import { importsOf, nameOf, rootOf, walk, type Node } from './ast.ts';

const LISTS: Record<string, string> = {
  'react-router-dom': 'Link NavLink', 'react-router': 'Link NavLink', '@tanstack/react-router': 'Link', 'lucide-react': '*',
  'antd': 'Alert Avatar Badge Breadcrumb Breadcrumb.Item Button Button.Group Card Card.Grid Card.Meta Col Divider Empty Flex Layout Layout.Content Layout.Footer Layout.Header Layout.Sider List List.Item Progress Result Row Statistic Tag Tag.CheckableTag Tag.CheckableTagGroup Timeline Timeline.Item Typography Typography.Link Typography.Paragraph Typography.Text Typography.Title', // 6.7.5
  '@mui/material': 'Alert AlertTitle AppBar Avatar Badge Box Breadcrumbs Button ButtonGroup Card CardActionArea CardActions CardContent CardHeader CardMedia Chip Container Divider Fab Grid IconButton LinearProgress Link List ListItem ListItemAvatar ListItemButton ListItemIcon ListItemSecondaryAction ListItemText Paper Stack Table TableBody TableCell TableContainer TableFooter TableHead TableRow TableSortLabel Toolbar Typography', // 9.6.0
  'react-bootstrap': 'Alert Alert.Heading Alert.Link AlertHeading AlertLink Anchor Badge Breadcrumb Breadcrumb.Item BreadcrumbItem Button ButtonGroup Card Card.Body Card.Footer Card.Header Card.Img Card.ImgOverlay Card.Link Card.Subtitle Card.Text Card.Title CardBody CardFooter CardGroup CardHeader CardImg CardImgOverlay CardLink CardSubtitle CardText CardTitle CloseButton Col Container Figure Figure.Caption Figure.Image Image ListGroup ListGroup.Item ListGroupItem Nav Nav.Item Nav.Link NavItem NavLink Navbar Navbar.Brand Navbar.Text NavbarBrand NavbarText Row Stack Table', // 2.10.10
  'reactstrap': 'Alert Badge Breadcrumb BreadcrumbItem Button ButtonGroup Card CardBody CardColumns CardDeck CardFooter CardGroup CardHeader CardImg CardImgOverlay CardLink CardSubtitle CardText CardTitle CloseButton Col Container List ListGroup ListGroupItem ListGroupItemHeading ListGroupItemText ListInlineItem Nav NavItem NavLink Navbar NavbarBrand NavbarText Progress Row Table', // 9.2.3
  '@mantine/core': 'ActionIcon Alert Anchor Avatar Avatar.Group Badge Blockquote Box Breadcrumbs Button Button.Group Button.GroupSection ButtonGroup Card Card.Section Center CloseButton Code Container DataList.Item DataList.ItemLabel DataList.ItemValue Divider Flex Group Image Kbd List List.Item Mark NavLink Paper Progress SimpleGrid Stack Stat.Diff Stat.Icon Stat.Label Stat.Value Table Table.Caption Table.ScrollContainer Table.Tbody Table.Td Table.Tfoot Table.Th Table.Thead Table.Tr TableScrollContainer Text ThemeIcon Timeline Timeline.Item Title Toolbar Typography', // 9.9.3
  '@radix-ui/themes': 'Badge Blockquote Box Button Callout.Icon Callout.Root Callout.Text Card Code Container DataList.Item DataList.Label DataList.Root DataList.Value Em Flex Grid Heading IconButton Kbd Link Progress Quote Section Separator Strong Table.Body Table.Cell Table.ColumnHeaderCell Table.Header Table.Root Table.Row Table.RowHeaderCell Text', // 3.3.0
  '@chakra-ui/react': 'Alert.Content Alert.Description Alert.Indicator Alert.Root Alert.Title AlertRoot Avatar.Fallback Avatar.Icon Avatar.Image Avatar.Root Badge Blockquote.Caption Blockquote.Content Blockquote.Icon Blockquote.Root Box Breadcrumb.CurrentLink Breadcrumb.Ellipsis Breadcrumb.Item Breadcrumb.Link Breadcrumb.List Breadcrumb.Root Breadcrumb.Separator BreadcrumbRoot Button ButtonGroup Card.Body Card.Description Card.Footer Card.Header Card.Root Card.Title CardRoot Center CloseButton Code Container DataList.Item DataList.ItemLabel DataList.ItemValue DataList.Root Em Flex Grid GridItem Group HStack Heading IconButton Image Kbd Link List.Indicator List.Item List.Root Mark Quote Separator SimpleGrid Stack Stat.DownIndicator Stat.HelpText Stat.Label Stat.Root Stat.UpIndicator Stat.ValueText Stat.ValueUnit Strong Table.Body Table.Caption Table.Cell Table.ColumnHeader Table.Footer Table.Header Table.Root Table.Row Table.ScrollArea TableRoot TableScrollArea Tag.EndElement Tag.Label Tag.Root Tag.StartElement Text Timeline.Connector Timeline.Content Timeline.Description Timeline.Indicator Timeline.Item Timeline.Root Timeline.Separator Timeline.Title VStack', // 3.38.0
};
const KNOWN = new Map(Object.entries(LISTS).map(([from, names]) => [from, new Set(names.split(' '))]));

/** The package and the name in it: also for `const { Text } = Typography`, `const Body = Card.Body` and `import Card from '@mui/material/Card'`. */
function source(ast: File, name: string, deep = 0): { from: string; name: string } | null {
  const [root, ...rest] = name.split('.'), i = importsOf(ast).get(root), join = (first: string) => [first, ...rest].filter(Boolean).join('.');
  if (i) { if (i.type) return null; if (i.name === '*') return { from: i.from, name: join('') }; if (i.name !== 'default') return { from: i.from, name: join(i.name) }; const cut = i.from.lastIndexOf('/'), part = i.from.slice(cut + 1); return cut > 0 && /^[A-Z]/.test(part) ? { from: i.from.slice(0, cut), name: join(part) } : null }
  if (deep > 3) return null; const made: string[] = []; let other = 0;
  walk(ast.program, n => {
    if (n.type !== 'VariableDeclarator') return; const init = n.init && (n.init.type === 'Identifier' || n.init.type === 'MemberExpression') && !(n.init.type === 'MemberExpression' && n.init.computed) ? nameOf(n.init as Node) : '';
    if (n.id.type === 'Identifier' && n.id.name === root) { if (init) made.push(init); else other++ }
    if (n.id.type === 'ObjectPattern') for (const p of n.id.properties) if (p.type === 'ObjectProperty' && !p.computed && p.value.type === 'Identifier' && p.value.name === root) { if (init) made.push(`${init}.${nameOf(p.key as Node)}`); else other++ }
  });
  return made.length === 1 && !other && rootOf(made[0]) !== root ? source(ast, [made[0], ...rest].join('.'), deep + 1) : null;
}
export function passesOn(ast: File, name: string): boolean { const s = source(ast, name), k = s && KNOWN.get(s.from); return !!k && !!s!.name && (k.has(s!.name) || k.has('*')) }

/** Class names for these are always text. A NavLink may get a function that makes them. */
export const takesText = (ast: File, name: string) => passesOn(ast, name) && !/router/.test(source(ast, name)!.from);

/** `<Trans>` makes the key of a translation out of what is inside it, attributes included: one more, and it finds no translation. */
export const countsProps = (ast: File, name: string) => { const i = importsOf(ast).get(rootOf(name)); return !!i && /^(react-i18next|next-i18next)(\/|$)/.test(i.from) && /^Trans/.test(i.name === '*' ? name.split('.')[1] ?? '' : i.name) };
