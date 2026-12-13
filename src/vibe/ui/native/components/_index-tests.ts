type AssertAssignable<Target, Source extends Target> = Source;

/**
 * UI Component Exports
 *
 * This file re-exports all UI components and functions (excluding types).
 * For icons, use `export * from "./icons"` to get all icon exports.
 */

// ============================================================================
// Components
// ============================================================================

// accordion
import type * as webAccordion from "../../web/components/accordion";
import type * as Accordion from "./accordion";
export type TestAccordion = AssertAssignable<
  typeof webAccordion,
  typeof Accordion
>;
export * from "./accordion";

// alert
import type * as webAlert from "../../web/components/alert";
import type * as Alert from "./alert";
export type TestAlert = AssertAssignable<typeof webAlert, typeof Alert>;
export * from "./alert";

// alert-dialog
import type * as webAlertDialog from "../../web/components/alert-dialog";
import type * as AlertDialog from "./alert-dialog";
export type TestAlertDialog = AssertAssignable<
  typeof webAlertDialog,
  typeof AlertDialog
>;
export * from "./alert-dialog";

// aspect-ratio
import type * as webAspectRatio from "../../web/components/aspect-ratio";
import type * as AspectRatio from "./aspect-ratio";
export type TestAspectRatio = AssertAssignable<
  typeof webAspectRatio,
  typeof AspectRatio
>;
export * from "./aspect-ratio";

// autocomplete-field
import type * as webAutocompleteField from "../../web/components/autocomplete-field";
import type * as AutocompleteField from "./autocomplete-field";
export type TestAutocompleteField = AssertAssignable<
  typeof webAutocompleteField,
  typeof AutocompleteField
>;
export * from "./autocomplete-field";

// avatar
import type * as webAvatar from "../../web/components/avatar";
import type * as Avatar from "./avatar";
export type TestAvatar = AssertAssignable<typeof webAvatar, typeof Avatar>;
export * from "./avatar";

// badge
import type * as webBadge from "../../web/components/badge";
import type * as Badge from "./badge";
export type TestBadge = AssertAssignable<typeof webBadge, typeof Badge>;
export * from "./badge";

// body
import type * as webBody from "../../web/components/body";
import type * as Body from "./body";
export type TestBody = AssertAssignable<typeof webBody, typeof Body>;
export * from "./body";

// breadcrumb
import type * as webBreadcrumb from "../../web/components/breadcrumb";
import type * as Breadcrumb from "./breadcrumb";
export type TestBreadcrumb = AssertAssignable<
  typeof webBreadcrumb,
  typeof Breadcrumb
>;
export * from "./breadcrumb";

// button
import type * as webButton from "../../web/components/button";
import type * as Button from "./button";
export type TestButton = AssertAssignable<typeof webButton, typeof Button>;
export * from "./button";

// calendar
import type * as webCalendar from "../../web/components/calendar";
import type * as Calendar from "./calendar";
export type TestCalendar = AssertAssignable<
  typeof webCalendar,
  typeof Calendar
>;
export * from "./calendar";

// card
import type * as webCard from "../../web/components/card";
import type * as Card from "./card";
export type TestCard = AssertAssignable<typeof webCard, typeof Card>;
export * from "./card";

// carousel
import type * as webCarousel from "../../web/components/carousel";
import type * as Carousel from "./carousel";
export type TestCarousel = AssertAssignable<
  typeof webCarousel,
  typeof Carousel
>;
export * from "./carousel";

// chart
import type * as webChart from "../../web/components/chart";
import type * as Chart from "./chart";
export type TestChart = AssertAssignable<typeof webChart, typeof Chart>;
export * from "./chart";

// checkbox
import type * as webCheckbox from "../../web/components/checkbox";
import type * as Checkbox from "./checkbox";
export type TestCheckbox = AssertAssignable<
  typeof webCheckbox,
  typeof Checkbox
>;
export * from "./checkbox";

// collapsible
import type * as webCollapsible from "../../web/components/collapsible";
import type * as Collapsible from "./collapsible";
export type TestCollapsible = AssertAssignable<
  typeof webCollapsible,
  typeof Collapsible
>;
export * from "./collapsible";

// command
import type * as webCommand from "../../web/components/command";
import type * as Command from "./command";
export type TestCommand = AssertAssignable<typeof webCommand, typeof Command>;
export * from "./command";

// container
import type * as webContainer from "../../web/components/container";
import type * as Container from "./container";
export type TestContainer = AssertAssignable<
  typeof webContainer,
  typeof Container
>;
export * from "./container";

// context-menu
import type * as webContextMenu from "../../web/components/context-menu";
import type * as ContextMenu from "./context-menu";
export type TestContextMenu = AssertAssignable<
  typeof webContextMenu,
  typeof ContextMenu
>;
export * from "./context-menu";

// data-table
import type * as webDataTable from "../../web/components/data-table";
import type * as DataTable from "./data-table";
export type TestDataTable = AssertAssignable<
  typeof webDataTable,
  typeof DataTable
>;
export * from "./data-table";

// dialog
import type * as webDialog from "../../web/components/dialog";
import type * as Dialog from "./dialog";
export type TestDialog = AssertAssignable<typeof webDialog, typeof Dialog>;
export * from "./dialog";

// div
import type * as webDiv from "../../web/components/div";
import type * as Div from "./div";
export type TestDiv = AssertAssignable<typeof webDiv, typeof Div>;
export * from "./div";

// drawer
import type * as webDrawer from "../../web/components/drawer";
import type * as Drawer from "./drawer";
export type TestDrawer = AssertAssignable<typeof webDrawer, typeof Drawer>;
export * from "./drawer";

// dropdown-item
import type * as webDropdownItem from "../../web/components/dropdown-item";
import type * as DropdownItem from "./dropdown-item";
export type TestDropdownItem = AssertAssignable<
  typeof webDropdownItem,
  typeof DropdownItem
>;
export * from "./dropdown-item";

// dropdown-menu
import type * as webDropdownMenu from "../../web/components/dropdown-menu";
import type * as DropdownMenu from "./dropdown-menu";
export type TestDropdownMenu = AssertAssignable<
  typeof webDropdownMenu,
  typeof DropdownMenu
>;
export * from "./dropdown-menu";

// ============================================================================
// Form Components
// ============================================================================

// form-element
import type * as webFormElement from "../../web/components/form-element";
import type * as FormElement from "./form-element";
export type TestFormElement = AssertAssignable<
  typeof webFormElement,
  typeof FormElement
>;
export * from "./form-element";

// form/endpoint-form-field
import type * as webEndpointFormField from "../../web/components/form/endpoint-form-field";
import type * as EndpointFormField from "./form/endpoint-form-field";
export type TestEndpointFormField = AssertAssignable<
  typeof webEndpointFormField,
  typeof EndpointFormField
>;
export * from "./form/endpoint-form-field";

// form/form
import type * as webFormForm from "../../web/components/form/form";
import type * as FormForm from "./form/form";
export type TestFormForm = AssertAssignable<
  typeof webFormForm,
  typeof FormForm
>;
export * from "./form/form";

// form/form-alert
import type * as webFormAlert from "../../web/components/form/form-alert";
import type * as FormAlert from "./form/form-alert";
export type TestFormAlert = AssertAssignable<
  typeof webFormAlert,
  typeof FormAlert
>;
export * from "./form/form-alert";

// form/form-section
import type * as webFormSection from "../../web/components/form/form-section";
import type * as FormSection from "./form/form-section";
export type TestFormSection = AssertAssignable<
  typeof webFormSection,
  typeof FormSection
>;
export * from "./form/form-section";

// ============================================================================
// Layout & Container Components
// ============================================================================

// hover-card
import type * as webHoverCard from "../../web/components/hover-card";
import type * as HoverCard from "./hover-card";
export type TestHoverCard = AssertAssignable<
  typeof webHoverCard,
  typeof HoverCard
>;
export * from "./hover-card";

// html
import type * as webHtml from "../../web/components/html";
import type * as Html from "./html";
export type TestHtml = AssertAssignable<typeof webHtml, typeof Html>;
export * from "./html";

// image
import type * as webImage from "../../web/components/image";
import type * as Image from "./image";
export type TestImage = AssertAssignable<typeof webImage, typeof Image>;
export * from "./image";

// input
import type * as webInput from "../../web/components/input";
import type * as Input from "./input";
export type TestInput = AssertAssignable<typeof webInput, typeof Input>;
export * from "./input";

// input-otp
import type * as webInputOTP from "../../web/components/input-otp";
import type * as InputOTP from "./input-otp";
export type TestInputOTP = AssertAssignable<
  typeof webInputOTP,
  typeof InputOTP
>;
export * from "./input-otp";

// kbd
import type * as webKbd from "../../web/components/kbd";
import type * as Kbd from "./kbd";
export type TestKbd = AssertAssignable<typeof webKbd, typeof Kbd>;
export * from "./kbd";

// keyboard-avoiding-view
import type * as webKeyboardAvoidingView from "../../web/components/keyboard-avoiding-view";
import type * as KeyboardAvoidingView from "./keyboard-avoiding-view";
export type TestKeyboardAvoidingView = AssertAssignable<
  typeof webKeyboardAvoidingView,
  typeof KeyboardAvoidingView
>;
export * from "./keyboard-avoiding-view";

// label
import type * as webLabel from "../../web/components/label";
import type * as Label from "./label";
export type TestLabel = AssertAssignable<typeof webLabel, typeof Label>;
export * from "./label";

// li
import type * as webLi from "../../web/components/li";
import type * as Li from "./li";
export type TestLi = AssertAssignable<typeof webLi, typeof Li>;
export * from "./li";

// link
import type * as webLink from "../../web/components/link";
import type * as Link from "./link";
export type TestLink = AssertAssignable<typeof webLink, typeof Link>;
export * from "./link";

// markdown
import type * as webMarkdown from "../../web/components/markdown";
import type * as Markdown from "./markdown";
export type TestMarkdown = AssertAssignable<
  typeof webMarkdown,
  typeof Markdown
>;
export * from "./markdown";

// menubar
import type * as webMenubar from "../../web/components/menubar";
import type * as Menubar from "./menubar";
export type TestMenubar = AssertAssignable<typeof webMenubar, typeof Menubar>;
export * from "./menubar";

// motion
import type * as webMotion from "../../web/components/motion";
import type * as Motion from "./motion";
export type TestMotion = AssertAssignable<typeof webMotion, typeof Motion>;
export * from "./motion";

// multi-select
import type * as webMultiSelect from "../../web/components/multi-select";
import type * as MultiSelect from "./multi-select";
export type TestMultiSelect = AssertAssignable<
  typeof webMultiSelect,
  typeof MultiSelect
>;
export * from "./multi-select";

// navigation-menu
import type * as webNavigationMenu from "../../web/components/navigation-menu";
import type * as NavigationMenu from "./navigation-menu";
export type TestNavigationMenu = AssertAssignable<
  typeof webNavigationMenu,
  typeof NavigationMenu
>;
export * from "./navigation-menu";

// number-input
import type * as webNumberInput from "../../web/components/number-input";
import type * as NumberInput from "./number-input";
export type TestNumberInput = AssertAssignable<
  typeof webNumberInput,
  typeof NumberInput
>;
export * from "./number-input";

// ol
import type * as webOl from "../../web/components/ol";
import type * as Ol from "./ol";
export type TestOl = AssertAssignable<typeof webOl, typeof Ol>;
export * from "./ol";

// page-layout
import type * as webPageLayout from "../../web/components/page-layout";
import type * as PageLayout from "./page-layout";
export type TestPageLayout = AssertAssignable<
  typeof webPageLayout,
  typeof PageLayout
>;
export * from "./page-layout";

// pagination
import type * as webPagination from "../../web/components/pagination";
import type * as Pagination from "./pagination";
export type TestPagination = AssertAssignable<
  typeof webPagination,
  typeof Pagination
>;
export * from "./pagination";

// phone-field
import type * as webPhoneField from "../../web/components/phone-field";
import type * as PhoneField from "./phone-field";
export type TestPhoneField = AssertAssignable<
  typeof webPhoneField,
  typeof PhoneField
>;
export * from "./phone-field";

// popover
import type * as webPopover from "../../web/components/popover";
import type * as Popover from "./popover";
export type TestPopover = AssertAssignable<typeof webPopover, typeof Popover>;
export * from "./popover";

// pre
import type * as webPre from "../../web/components/pre";
import type * as Pre from "./pre";
export type TestPre = AssertAssignable<typeof webPre, typeof Pre>;
export * from "./pre";

// progress
import type * as webProgress from "../../web/components/progress";
import type * as Progress from "./progress";
export type TestProgress = AssertAssignable<
  typeof webProgress,
  typeof Progress
>;
export * from "./progress";

// radio-group
import type * as webRadioGroup from "../../web/components/radio-group";
import type * as RadioGroup from "./radio-group";
export type TestRadioGroup = AssertAssignable<
  typeof webRadioGroup,
  typeof RadioGroup
>;
export * from "./radio-group";

// range-slider
import type * as webRangeSlider from "../../web/components/range-slider";
import type * as RangeSlider from "./range-slider";
export type TestRangeSlider = AssertAssignable<
  typeof webRangeSlider,
  typeof RangeSlider
>;
export * from "./range-slider";

// resizable
import type * as webResizable from "../../web/components/resizable";
import type * as Resizable from "./resizable";
export type TestResizable = AssertAssignable<
  typeof webResizable,
  typeof Resizable
>;
export * from "./resizable";

// root-stack
import type * as webRootStack from "../../web/components/root-stack";
import type * as RootStack from "./root-stack";
export type TestRootStack = AssertAssignable<
  typeof webRootStack,
  typeof RootStack
>;
export * from "./root-stack";

// scroll-area
import type * as webScrollArea from "../../web/components/scroll-area";
import type * as ScrollArea from "./scroll-area";
export type TestScrollArea = AssertAssignable<
  typeof webScrollArea,
  typeof ScrollArea
>;
export * from "./scroll-area";

// section
import type * as webSection from "../../web/components/section";
import type * as Section from "./section";
export type TestSection = AssertAssignable<typeof webSection, typeof Section>;
export * from "./section";

// select
import type * as webSelect from "../../web/components/select";
import type * as Select from "./select";
export type TestSelect = AssertAssignable<typeof webSelect, typeof Select>;
export * from "./select";

// separator
import type * as webSeparator from "../../web/components/separator";
import type * as Separator from "./separator";
export type TestSeparator = AssertAssignable<
  typeof webSeparator,
  typeof Separator
>;
export * from "./separator";

// sheet
import type * as webSheet from "../../web/components/sheet";
import type * as Sheet from "./sheet";
export type TestSheet = AssertAssignable<typeof webSheet, typeof Sheet>;
export * from "./sheet";

// sidebar
import type * as webSidebar from "../../web/components/sidebar";
import type * as Sidebar from "./sidebar";
export type TestSidebar = AssertAssignable<typeof webSidebar, typeof Sidebar>;
export * from "./sidebar";

// skeleton
import type * as webSkeleton from "../../web/components/skeleton";
import type * as Skeleton from "./skeleton";
export type TestSkeleton = AssertAssignable<
  typeof webSkeleton,
  typeof Skeleton
>;
export * from "./skeleton";

// slider
import type * as webSlider from "../../web/components/slider";
import type * as Slider from "./slider";
export type TestSlider = AssertAssignable<typeof webSlider, typeof Slider>;
export * from "./slider";

// span
import type * as webSpan from "../../web/components/span";
import type * as Span from "./span";
export type TestSpan = AssertAssignable<typeof webSpan, typeof Span>;
export * from "./span";

// switch
import type * as webSwitch from "../../web/components/switch";
import type * as Switch from "./switch";
export type TestSwitch = AssertAssignable<typeof webSwitch, typeof Switch>;
export * from "./switch";

// table
import type * as webTable from "../../web/components/table";
import type * as Table from "./table";
export type TestTable = AssertAssignable<typeof webTable, typeof Table>;
export * from "./table";

// tabs
import type * as webTabs from "../../web/components/tabs";
import type * as Tabs from "./tabs";
export type TestTabs = AssertAssignable<typeof webTabs, typeof Tabs>;
export * from "./tabs";

// tags-field
import type * as webTagsField from "../../web/components/tags-field";
import type * as TagsField from "./tags-field";
export type TestTagsField = AssertAssignable<
  typeof webTagsField,
  typeof TagsField
>;
export * from "./tags-field";

// textarea
import type * as webTextarea from "../../web/components/textarea";
import type * as Textarea from "./textarea";
export type TestTextarea = AssertAssignable<
  typeof webTextarea,
  typeof Textarea
>;
export * from "./textarea";

// theme-provider
import type * as webThemeProvider from "../../web/components/theme-provider";
import type * as ThemeProvider from "./theme-provider";
export type TestThemeProvider = AssertAssignable<
  typeof webThemeProvider,
  typeof ThemeProvider
>;
export * from "./theme-provider";

// title
import type * as webTitle from "../../web/components/title";
import type * as Title from "./title";
export type TestTitle = AssertAssignable<typeof webTitle, typeof Title>;
export * from "./title";

// toast
import type * as webToast from "../../web/components/toast";
import type * as Toast from "./toast";
export type TestToast = AssertAssignable<typeof webToast, typeof Toast>;
export * from "./toast";

// toaster
import type * as webToaster from "../../web/components/toaster";
import type * as Toaster from "./toaster";
export type TestToaster = AssertAssignable<typeof webToaster, typeof Toaster>;
export * from "./toaster";

// toggle
import type * as webToggle from "../../web/components/toggle";
import type * as Toggle from "./toggle";
export type TestToggle = AssertAssignable<typeof webToggle, typeof Toggle>;
export * from "./toggle";

// toggle-group
import type * as webToggleGroup from "../../web/components/toggle-group";
import type * as ToggleGroup from "./toggle-group";
export type TestToggleGroup = AssertAssignable<
  typeof webToggleGroup,
  typeof ToggleGroup
>;
export * from "./toggle-group";

// tooltip
import type * as webTooltip from "../../web/components/tooltip";
import type * as Tooltip from "./tooltip";
export type TestTooltip = AssertAssignable<typeof webTooltip, typeof Tooltip>;
export * from "./tooltip";

// typography
import type * as webTypography from "../../web/components/typography";
import type * as Typography from "./typography";
export type TestTypography = AssertAssignable<
  typeof webTypography,
  typeof Typography
>;
export * from "./typography";

// ul
import type * as webUl from "../../web/components/ul";
import type * as Ul from "./ul";
export type TestUl = AssertAssignable<typeof webUl, typeof Ul>;
export * from "./ul";

// widget-shell
import type * as webWidgetShell from "../../web/components/widget-shell";
import type * as WidgetShell from "./widget-shell";
export type TestWidgetShell = AssertAssignable<
  typeof webWidgetShell,
  typeof WidgetShell
>;
export * from "./widget-shell";

// widget-header
import type * as webWidgetHeader from "../../web/components/widget-header";
import type * as WidgetHeader from "./widget-header";
export type TestWidgetHeader = AssertAssignable<
  typeof webWidgetHeader,
  typeof WidgetHeader
>;
export * from "./widget-header";

// slot-portal
import type * as webSlotPortal from "../../web/components/slot-portal";
import type * as SlotPortal from "./slot-portal";
export type TestSlotPortal = AssertAssignable<
  typeof webSlotPortal,
  typeof SlotPortal
>;
export * from "./slot-portal";

// metric-card
import type * as webMetricCard from "../../web/components/metric-card";
import type * as MetricCard from "./metric-card";
export type TestMetricCard = AssertAssignable<
  typeof webMetricCard,
  typeof MetricCard
>;
export * from "./metric-card";

// metric-grid
import type * as webMetricGrid from "../../web/components/metric-grid";
import type * as MetricGrid from "./metric-grid";
export type TestMetricGrid = AssertAssignable<
  typeof webMetricGrid,
  typeof MetricGrid
>;
export * from "./metric-grid";

// status-pill
import type * as webStatusPill from "../../web/components/status-pill";
import type * as StatusPill from "./status-pill";
export type TestStatusPill = AssertAssignable<
  typeof webStatusPill,
  typeof StatusPill
>;
export * from "./status-pill";

// detail-grid
import type * as webDetailGrid from "../../web/components/detail-grid";
import type * as DetailGrid from "./detail-grid";
export type TestDetailGrid = AssertAssignable<
  typeof webDetailGrid,
  typeof DetailGrid
>;
export * from "./detail-grid";

// list-item
import type * as webListItem from "../../web/components/list-item";
import type * as ListItem from "./list-item";
export type TestListItem = AssertAssignable<
  typeof webListItem,
  typeof ListItem
>;
export * from "./list-item";

// section-group
import type * as webSectionGroup from "../../web/components/section-group";
import type * as SectionGroup from "./section-group";
export type TestSectionGroup = AssertAssignable<
  typeof webSectionGroup,
  typeof SectionGroup
>;
export * from "./section-group";

// empty-block
import type * as webEmptyBlock from "../../web/components/empty-block";
import type * as EmptyBlock from "./empty-block";
export type TestEmptyBlock = AssertAssignable<
  typeof webEmptyBlock,
  typeof EmptyBlock
>;
export * from "./empty-block";

// loading-block
import type * as webLoadingBlock from "../../web/components/loading-block";
import type * as LoadingBlock from "./loading-block";
export type TestLoadingBlock = AssertAssignable<
  typeof webLoadingBlock,
  typeof LoadingBlock
>;
export * from "./loading-block";

// progress-block
import type * as webProgressBlock from "../../web/components/progress-block";
import type * as ProgressBlock from "./progress-block";
export type TestProgressBlock = AssertAssignable<
  typeof webProgressBlock,
  typeof ProgressBlock
>;
export * from "./progress-block";

// action-card
import type * as webActionCard from "../../web/components/action-card";
import type * as ActionCard from "./action-card";
export type TestActionCard = AssertAssignable<
  typeof webActionCard,
  typeof ActionCard
>;
export * from "./action-card";

// result-banner
import type * as webResultBanner from "../../web/components/result-banner";
import type * as ResultBanner from "./result-banner";
export type TestResultBanner = AssertAssignable<
  typeof webResultBanner,
  typeof ResultBanner
>;
export * from "./result-banner";
