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
  // M3 — trips
  'A reason is required when returning an order': 'Cần nhập lý do khi trả đơn về.',
  'Another delivery trip is already active. End it before starting a new one.':
    'Đang có một chuyến giao khác. Kết thúc chuyến đó trước khi bắt đầu chuyến mới.',
  'Cannot complete delivery on a deleted order': 'Không thể giao đơn đã xóa.',
  'Deliver or return every pending stop before ending the trip':
    'Cần giao hoặc trả hết các điểm còn lại trước khi kết thúc chuyến.',
  'Manual sequence does not match the selected orders':
    'Thứ tự tự chọn không khớp với các đơn đã chọn.',
  'Manual sequence must include every selected order exactly once':
    'Thứ tự tự chọn phải có đủ từng đơn đã chọn, không trùng lặp.',
  'Nothing to reoptimize': 'Không còn điểm nào để tối ưu lại.',
  'Route optimization failed. Keep the manual sequence or retry.':
    'Không tối ưu lại được lộ trình. Giữ thứ tự hiện tại hoặc thử lại.',
  'Only pending stops can be skipped': 'Chỉ bỏ qua được điểm đang chờ giao.',
  'Only skipped stops can be resumed': 'Chỉ giao lại được điểm đã tạm bỏ qua.',
  'Only unresolved stops can be returned': 'Chỉ trả về được điểm chưa xử lý.',
  'Order is no longer assigned to this trip': 'Đơn không còn thuộc chuyến này. Tải lại trang.',
  'Order is not awaiting kitchen review': 'Đơn không nằm trong trạng thái chờ bếp kiểm tra.',
  'Order state changed concurrently. Refresh and retry.':
    'Đơn vừa bị thay đổi ở nơi khác. Tải lại rồi thử lại.',
  'Skipped stops must be resumed or returned before ending the trip':
    'Các điểm tạm bỏ qua phải được giao lại hoặc trả về trước khi kết thúc chuyến.',
  'Some orders are missing': 'Một số đơn không còn tồn tại.',
  'Some orders were not found': 'Không tìm thấy một số đơn.',
  'Stop not found': 'Không tìm thấy điểm giao.',
  'The reorder must include every remaining stop exactly once':
    'Thứ tự mới phải có đủ từng điểm còn lại, không trùng lặp.',
  'This stop is already delivered. Refresh to see the latest state.':
    'Điểm này đã được xác nhận giao. Tải lại để xem trạng thái mới nhất.',
  'Trip changed concurrently. Refresh and retry.':
    'Chuyến giao vừa bị thay đổi. Tải lại rồi thử lại.',
  'Trip creation did not complete': 'Chưa tạo được chuyến giao. Vui lòng thử lại.',
  'Trip is already closed': 'Chuyến giao đã kết thúc.',
  'Trip is closed': 'Chuyến giao đã kết thúc.',
  'Trip not found': 'Không tìm thấy chuyến giao.',
  'Confirming delivery without full payment requires explicit confirmation':
    'Giao hàng khi chưa thu đủ tiền cần xác nhận rõ ràng.',
  'The delivery origin is not configured': 'Chưa đặt Điểm xuất phát. Vào Cài đặt để cấu hình.',
  'Delivery origin is not configured. Set Điểm xuất phát in Settings first.':
    'Chưa đặt Điểm xuất phát. Vào Cài đặt để cấu hình trước khi lên lộ trình.',
  'Starting point is not a recognizable address. Configure Điểm xuất phát in Settings.':
    'Điểm xuất phát chưa phải địa chỉ nhận ra được. Cấu hình lại trong Cài đặt.',
  'This text is not a recognizable address. Paste a Google Maps link or enter a street address.':
    'Chưa nhận ra địa chỉ này. Dán link Google Maps hoặc nhập địa chỉ đường.',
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
  [
    /^Order .+ is no longer available for a trip$/,
    'Một đơn không còn sẵn sàng cho chuyến giao — có thể vừa bị thay đổi ở thiết bị khác. Tải lại rồi thử lại.',
  ],
  [
    /^Orders not eligible for a trip: .+$/,
    'Một số đơn không đủ điều kiện giao (chưa đóng gói xong, thiếu địa chỉ hợp lệ, hoặc đã có trong chuyến khác).',
  ],
  [
    /^Route optimization failed/,
    'Không tính được lộ trình qua Google Maps. Vẫn có thể xếp thứ tự thủ công và giao bình thường.',
  ],
  [
    /^Routing provider unavailable/,
    'Không kết nối được Google Maps. Vẫn có thể xếp thứ tự thủ công và giao bình thường.',
  ],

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
