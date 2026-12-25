/**
 * Presentation-layer translation of server error messages into Vietnamese.
 * Matched exactly (or by prefix for dynamic messages); unknown messages fall
 * back to a generic Vietnamese error so no English reaches the interface.
 */
const exact: Record<string, string> = {
  'Incorrect passcode': 'Sai mật mã. Vui lòng thử lại.',
  'Too many attempts': 'Quá nhiều lần thử sai. Vui lòng đợi rồi thử lại.',
  'Too many incorrect attempts. Try again in 15 minutes.':
    'Quá nhiều lần thử sai. Vui lòng thử lại sau 15 phút.',
  'Cancellation reason is required': 'Vui lòng nhập lý do hủy đơn.',
  'Cannot change kitchen state on a canceled order': 'Không thể cập nhật bếp cho đơn đã hủy.',
  'Cannot record payment on a canceled order': 'Không thể thu tiền cho đơn đã hủy.',
  'Cannot resolve location on a canceled order': 'Không thể bổ sung vị trí cho đơn đã hủy.',
  'Customer not found': 'Không tìm thấy khách hàng.',
  'Deposit cannot exceed the order total': 'Tiền cọc không được vượt quá tổng đơn.',
  'Discount cannot exceed subtotal plus delivery fee': 'Giảm giá không được lớn hơn tổng tiền.',
  'Invalid kitchen state': 'Trạng thái bếp không hợp lệ.',
  'Kitchen update conflicted with another change. Refresh and retry.':
    'Bếp vừa bị thay đổi ở nơi khác. Tải lại rồi thử lại.',
  'Location not found': 'Không tìm thấy địa chỉ.',
  'Location not found or already archived': 'Không tìm thấy địa chỉ hoặc đã lưu trữ.',
  'Location not found or not archived': 'Không tìm thấy địa chỉ hoặc chưa lưu trữ.',
  'Only delivery orders have locations': 'Chỉ đơn giao hàng mới có địa chỉ.',
  'Only open orders can adopt location updates': 'Chỉ đơn đang mở mới cập nhật địa chỉ được.',
  'Only unassigned open orders can be edited in M1': 'Chỉ sửa được đơn đang mở.',
  'Order cannot be canceled in its current state/version': 'Không thể hủy đơn ở trạng thái này.',
  'Order is already fulfilled': 'Đơn đã hoàn tất.',
  'Order is not linked to a saved location': 'Đơn chưa gắn với địa chỉ đã lưu.',
  'Order item is required': 'Thiếu món trong đơn.',
  'Order item not found': 'Không tìm thấy món trong đơn.',
  'Order not found': 'Không tìm thấy đơn hàng.',
  'Order total cannot be reduced below amount already collected; refund first':
    'Không thể giảm tổng đơn thấp hơn tiền đã thu; hãy hoàn tiền trước.',
  'Order was changed by someone else. Refresh before saving.':
    'Đơn vừa bị người khác thay đổi. Tải lại trước khi lưu.',
  'Original payment not found for this order': 'Không tìm thấy khoản thu gốc của đơn này.',
  'Payment conflicted with another payment. Retry after refreshing.':
    'Khoản thu bị xung đột với khoản khác. Tải lại rồi thử lại.',
  'Payment idempotency key was already used with different details':
    'Yêu cầu thanh toán trùng với nội dung khác.',
  'Payment would exceed the outstanding order balance': 'Số tiền vượt quá phần còn phải thu.',
  'Product not found': 'Không tìm thấy sản phẩm.',
  'Refund cannot exceed net collected receipts': 'Hoàn tiền không được vượt quá tiền đã thu.',
  'Refund exceeds the refundable amount for this payment':
    'Hoàn vượt quá số cho phép của khoản thu này.',
  'Saved location not found': 'Không tìm thấy địa chỉ đã lưu.',
  'Saved location not found or archived': 'Không tìm thấy địa chỉ hoặc đã lưu trữ.',
  'Database is not configured. Contact the owner.': 'Chưa cấu hình cơ sở dữ liệu. Liên hệ chủ nhà.',
  'Access control is not configured. The owner must set environment variables.':
    'Chưa cấu hình truy cập. Chủ nhà cần thiết lập biến môi trường.',
  'Something went wrong. Please retry.': 'Có lỗi xảy ra. Vui lòng thử lại.',
  'Enter a valid phone number': 'Vui lòng nhập số điện thoại hợp lệ',
  'Delivery requires a location': 'Đơn giao hàng cần có địa chỉ.',
  'Delivery window requires start and end times': 'Giờ hẹn cần có cả giờ bắt đầu và kết thúc.',
  'Window end must be after start': 'Giờ kết thúc phải sau giờ bắt đầu.',
  'Enter a Google Maps link or address, or confirm the existing one':
    'Nhập link Google Maps hoặc địa chỉ, hoặc xác nhận địa chỉ hiện tại.',
  Required: 'Vui lòng nhập thông tin này.',
  'Invalid input': 'Thông tin chưa hợp lệ.',
  'Phone number is required': 'Vui lòng nhập số điện thoại',
  'Enter a 10-digit US phone number or full international format':
    'Nhập số điện thoại Mỹ 10 chữ số hoặc đầy đủ mã quốc gia',
};

const patterns: Array<[RegExp, string]> = [
  [/^Too small/, 'Giá trị quá nhỏ.'],
  [/^Too big/, 'Giá trị quá lớn.'],
  [/^Invalid (string|number|date|input)/, 'Thông tin chưa hợp lệ.'],
  [/^String must contain at least/, 'Nội dung quá ngắn.'],
  [
    /^Alias conflicts with existing saved location/,
    'Tên gọi trùng với địa chỉ đã lưu khác. Tên gọi phải rõ ràng.',
  ],
  [/^Product .+ is not active$/, 'Sản phẩm không còn hoạt động.'],
  [
    /^This text is not a recognizable address/,
    'Chưa nhận ra địa chỉ này. Dán link Google Maps hoặc nhập địa chỉ đường trước.',
  ],
  [/^Invalid Google Maps link|not a Google Maps link/i, 'Link Google Maps không hợp lệ.'],
  [/^Not a valid URL$/, 'Link không hợp lệ.'],
];

export function translateError(message: string): string {
  if (!message) return 'Có lỗi xảy ra. Vui lòng thử lại.';
  if (exact[message]) return exact[message];
  for (const [pattern, translation] of patterns) {
    if (pattern.test(message)) return translation;
  }
  // Zod-style validation messages are already authored in Vietnamese — pass through.
  if (/[^\x00-\x7F]/.test(message)) return message;
  return message in exact ? exact[message] : fallbackOrOriginal(message);
}

function fallbackOrOriginal(message: string): string {
  // Short technical strings (ids, enums) are safe to show as-is; otherwise generic.
  if (/^[a-z0-9_\-./]{1,40}$/i.test(message)) return message;
  return 'Có lỗi xảy ra. Vui lòng thử lại.';
}
